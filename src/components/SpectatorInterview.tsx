import { StudioOrb } from './StudioOrb'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertCircle, Clock, DollarSign, Pause, PhoneOff, Play, RefreshCw } from 'lucide-react'
import { modelInfo } from '../config/models'
import { buildInterviewerPrompt } from '../config/prompts'
import { formatAppError, spectatorCopy } from '../i18n'
import { formatBrl, voiceCostUsd } from '../services/cost'
import { useSettings, type SettingsState } from '../store'
import type { CompanyBrief, InterviewConfig, InterviewPlan, ModelRef, TranscriptEntry, VoiceUsage } from '../types'
import { getVoiceBrokerStatus } from '../voice/broker'
import { startDualLiveSession } from '../voice/dualLive'
import { startSpectatorSession, type SpectatorCallbacks, type SpectatorPhase, type SpectatorSession } from '../voice/spectator'
import { Button, Card } from './ui'

interface Props {
  config: InterviewConfig
  brief: CompanyBrief
  plan: InterviewPlan
  previousCostUsd: number
  onFinish: (transcript: TranscriptEntry[], sessionCost: number) => void
}

interface LatestConnectContext {
  settings: SettingsState
  config: InterviewConfig
  brief: CompanyBrief
  plan: InterviewPlan
  interviewerRef: ModelRef
  candidateRef: ModelRef
  engine: SettingsState['candidateEngine']
}

/** Modo espectador: você ouve duas IAs conversando — entrevistador × candidata. */
export default function SpectatorInterview({ config, brief, plan, previousCostUsd, onFinish }: Props) {
  const settings = useSettings()
  const t = spectatorCopy[settings.uiLanguage]
  const [phase, setPhase] = useState<SpectatorPhase>('connecting')
  const [paused, setPaused] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [timeLeft, setTimeLeft] = useState(config.duration * 60)
  const [sessionCost, setSessionCost] = useState(0)

  const sessionRef = useRef<SpectatorSession | null>(null)
  const attemptRef = useRef<AbortController | null>(null)
  const transcriptRef = useRef<TranscriptEntry[]>([])
  const costRef = useRef(0)
  const finishedRef = useRef(false)
  const finishRef = useRef<() => void>(() => {})

  const interviewerRef = settings.models.interviewer
  const candidateRef = settings.models.candidate
  const engine = settings.candidateEngine
  const latestConnectRef = useRef<LatestConnectContext>({
    settings,
    config,
    brief,
    plan,
    interviewerRef,
    candidateRef,
    engine,
  })

  useEffect(() => {
    latestConnectRef.current = {
      settings,
      config,
      brief,
      plan,
      interviewerRef,
      candidateRef,
      engine,
    }
  }, [settings, config, brief, plan, interviewerRef, candidateRef, engine])

  const stopAttempt = useCallback(() => {
    sessionRef.current?.stop()
    sessionRef.current = null
    attemptRef.current?.abort()
  }, [])

  const finish = useCallback(() => {
    if (finishedRef.current) return
    finishedRef.current = true
    stopAttempt()
    onFinish([...transcriptRef.current], costRef.current)
  }, [onFinish, stopAttempt])

  useEffect(() => {
    finishRef.current = finish
  }, [finish])

  const connect = useCallback(async () => {
    stopAttempt()
    const attempt = new AbortController()
    attemptRef.current = attempt
    const { signal } = attempt
    const latest = latestConnectRef.current
    const {
      settings: currentSettings,
      config: currentConfig,
      brief: currentBrief,
      plan: currentPlan,
      interviewerRef: currentInterviewerRef,
      candidateRef: currentCandidateRef,
      engine: currentEngine,
    } = latest
    // Switching the interface language must not restart the voice connection.
    const messages = spectatorCopy[currentSettings.uiLanguage]

    setError(null)
    setPaused(false)
    setPhase('connecting')

    let brokerStatus
    try {
      brokerStatus = await getVoiceBrokerStatus()
    } catch {
      if (!signal.aborted) setError(messages.brokerUnavailable)
      return
    }
    if (signal.aborted) return
    if (!brokerStatus.gemini) {
      setError(messages.missingGemini)
      return
    }
    const needsOpenAi = currentInterviewerRef.provider === 'openai' || (currentEngine === 'text-tts' && currentCandidateRef.provider === 'openai')
    if (needsOpenAi && !brokerStatus.openai) {
      setError(messages.missingOpenAi)
      return
    }
    if (currentEngine === 'gemini-live' && currentInterviewerRef.provider !== 'gemini') {
      setError(messages.dualRequiresGemini)
      return
    }
    if (currentEngine === 'text-tts' && currentCandidateRef.provider === 'openrouter' && !currentSettings.keys.openrouter?.trim()) {
      setError(messages.missingOpenRouter)
      return
    }

    const systemInstruction = buildInterviewerPrompt({
      template: currentSettings.interviewerTemplate,
      language: currentConfig.interviewLanguage,
      durationMinutes: currentConfig.duration,
      companyBrief: currentBrief.company_brief,
      styleProfile: currentBrief.interview_style_profile,
      plan: currentPlan.interview_plan,
      stressMode: currentConfig.stressMode,
      extraInstructions: currentSettings.extraInstructions,
    })

    const opts = {
      signal,
      config: currentConfig,
      keys: currentSettings.keys,
      interviewerRef: currentInterviewerRef,
      candidateRef: currentCandidateRef,
      systemInstruction,
      ttsModel: currentSettings.candidateTtsModel,
      candidateVoice: currentSettings.candidateVoice,
    }
    const addCost = (usd: number) => {
      if (signal.aborted) return
      costRef.current += usd
      setSessionCost(costRef.current)
    }
    const callbacks: SpectatorCallbacks = {
      onPhase: next => { if (!signal.aborted) setPhase(next) },
      onTranscript: (entry: TranscriptEntry) => {
        if (!signal.aborted) transcriptRef.current.push(entry)
      },
      onCandidateCost: addCost,
      onUsage: (delta: VoiceUsage) => addCost(voiceCostUsd(currentInterviewerRef, delta)),
      onEndRequested: (delaySec: number) => {
        setTimeout(() => { if (!signal.aborted) finishRef.current() }, (delaySec + 1.5) * 1000)
      },
      onError: (msg: string) => {
        if (!signal.aborted && !finishedRef.current) setError(formatAppError(msg, currentSettings.uiLanguage, messages.connectFailed))
      },
      onClose: () => {},
    }

    try {
      const session = currentEngine === 'gemini-live'
        ? await startDualLiveSession(opts, callbacks)
        : await startSpectatorSession(opts, callbacks)
      if (signal.aborted) session.stop()
      else sessionRef.current = session
    } catch (e) {
      if (!signal.aborted) setError(formatAppError(e, currentSettings.uiLanguage, messages.connectFailed))
    }
  }, [stopAttempt])

  useEffect(() => {
    const id = window.setTimeout(() => void connect(), 0)
    return () => {
      window.clearTimeout(id)
      stopAttempt()
    }
  }, [connect, stopAttempt])

  // Timer com hard-stop: modo autônomo não pode rodar indefinidamente.
  useEffect(() => {
    if (error || paused || phase === 'connecting' || phase === 'ended') return
    if (timeLeft <= -300) {
      finish()
      return
    }
    const id = setInterval(() => setTimeLeft((t) => t - 1), 1000)
    return () => clearInterval(id)
  }, [error, paused, phase, timeLeft, finish])

  const togglePause = () => {
    const next = !paused
    setPaused(next)
    sessionRef.current?.setPaused(next)
  }

  const formatTime = (s: number) => {
    const neg = s < 0
    const abs = Math.abs(s)
    return `${neg ? '+' : ''}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`
  }

  const overtime = timeLeft <= 0
  const lowTime = timeLeft > 0 && timeLeft < 300
  const totalBrl = formatBrl(previousCostUsd + sessionCost, settings.usdToBrl)

  return (
    <div className="studio-stage max-w-3xl mx-auto flex flex-col items-center gap-5">
      <div className="w-full flex items-center justify-between">
        <div
          className={`flex items-center gap-2 px-4 py-2 rounded-full font-mono text-lg font-bold border ${
            overtime
              ? 'bg-red-600 text-white border-red-500 animate-pulse'
              : lowTime
                ? 'bg-amber-500/10 text-amber-300 border-amber-500/40'
                : 'bg-slate-900 text-slate-200 border-slate-700'
          }`}
        >
          <Clock className="w-4 h-4" />
          {formatTime(timeLeft)}
        </div>
        <div className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 text-emerald-400 rounded-xl text-xs font-mono border border-slate-800">
          <DollarSign className="w-3.5 h-3.5" />
          {totalBrl} <span className="text-slate-600">{t.estimated}</span>
        </div>
      </div>

      <StudioOrb paused={paused} label={config.voiceName + " · " + (modelInfo(interviewerRef)?.label ?? interviewerRef.model) + "   /   " + settings.candidateVoice + " · " + (engine === "gemini-live" ? t.liveExperimental : candidateRef.model.split("/").pop())} />

      <div className="text-center">
        <h2 role="status" className="text-xl font-bold">{paused ? t.pausedTitle : t.phases[phase]}</h2>
        <p className="text-slate-400 mt-1 text-sm max-w-md">
          {paused
            ? t.pausedBody
            : t.body}
          {!paused && overtime && ` ${t.overtime}`}
        </p>
      </div>

      {error && (
        <Card className="p-5 border-red-500/40 bg-red-950/30 max-w-md text-center space-y-3">
          <div role="alert" className="flex items-center justify-center gap-2 text-red-300 font-medium text-sm">
            <AlertCircle className="w-5 h-5 shrink-0" />
            {error}
          </div>
          <div className="flex flex-wrap gap-2 justify-center">
            {phase === 'failed' ? (
              <Button variant="danger" onClick={() => { setError(null); sessionRef.current?.retryCandidate() }}>
                <span className="flex items-center gap-2"><RefreshCw className="w-4 h-4" /> {t.retryAnswer}</span>
              </Button>
            ) : (
              <Button variant="danger" onClick={() => void connect()}>
                <span className="flex items-center gap-2"><RefreshCw className="w-4 h-4" /> {t.reconnect}</span>
              </Button>
            )}
            <Button variant="secondary" onClick={finish}>{t.finish}</Button>
          </div>
        </Card>
      )}

      {!error && (
        <div className="flex flex-wrap gap-4 justify-center items-center">
          <Button
            onClick={togglePause}
            disabled={phase === 'connecting' || phase === 'ended'}
            variant="primary"
            className="rounded-full px-6"
          >
            <span className="flex items-center gap-2">
              {paused ? <><Play className="w-5 h-5" /> {t.resume}</> : <><Pause className="w-5 h-5" /> {t.pause}</>}
            </span>
          </Button>
          <Button variant="danger" onClick={finish} className="rounded-full px-6">
            <span className="flex items-center gap-2"><PhoneOff className="w-5 h-5" /> {t.finish}</span>
          </Button>
        </div>
      )}
    </div>
  )
}
