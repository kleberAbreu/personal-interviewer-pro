import { modelInfo } from '../config/models'
import { StudioOrb } from './StudioOrb'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertCircle, Clock, DollarSign, Mic, MicOff, Hand, Check, NotebookPen, Pause, PhoneOff, Play, RefreshCw } from 'lucide-react'
import { buildInterviewerPrompt } from '../config/prompts'
import { formatAppError, liveCopy } from '../i18n'
import { addVoiceUsage, emptyVoiceUsage, voiceCostUsd, formatBrl } from '../services/cost'
import { useSettings } from '../store'
import { startVoiceSession, type VoiceSession } from '../voice'
import { getVoiceBrokerStatus } from '../voice/broker'
import type { CompanyBrief, InterviewConfig, InterviewPlan, TranscriptEntry } from '../types'
import { Button, Card } from './ui'

import type { TurnPhase } from '../voice/interviewTurns'

interface Props {
  config: InterviewConfig
  brief: CompanyBrief
  plan: InterviewPlan
  previousCostUsd: number
  onFinish: (transcript: TranscriptEntry[], voiceCost: number) => void
}

export default function LiveInterview({ config, brief, plan, previousCostUsd, onFinish }: Props) {
  const settings = useSettings()
  const t = liveCopy[settings.uiLanguage]
  const [connected, setConnected] = useState(false)
  const [muted, setMuted] = useState(false)
  const [paused, setPaused] = useState(false)
  const manual = config.turnMode === 'manual'
  const [detector, setDetector] = useState<boolean | null>(null)
  const [turn, setTurn] = useState<TurnPhase>('waiting')
  const [emptyAnswer, setEmptyAnswer] = useState(false)
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [level, setLevel] = useState(0)
  const [timeLeft, setTimeLeft] = useState(config.duration * 60)
  const [voiceCost, setVoiceCost] = useState(0)

  const attemptRef = useRef<AbortController | null>(null)
  const sessionRef = useRef<VoiceSession | null>(null)
  const transcriptRef = useRef<TranscriptEntry[]>([])
  const voiceUsageRef = useRef(emptyVoiceUsage())
  const finishedRef = useRef(false)

  const [interviewerRef] = useState(settings.models.interviewer)

  const stopAttempt = useCallback(() => {
    // Gemini delivers pending text and usage synchronously in stop().
    sessionRef.current?.stop()
    sessionRef.current = null
    attemptRef.current?.abort()
  }, [])

  const finish = useCallback(() => {
    if (finishedRef.current) return
    finishedRef.current = true
    stopAttempt()
    const cost = voiceCostUsd(interviewerRef, voiceUsageRef.current)
    onFinish([...transcriptRef.current], cost)
  }, [onFinish, interviewerRef, stopAttempt])

  const connect = useCallback(async () => {
    stopAttempt()
    const attempt = new AbortController()
    attemptRef.current = attempt
    setPaused(false)
    setDetector(null)
    setTurn('waiting')
    setEmptyAnswer(false)
    setMuted(false)
    setError(null)
    setConnected(false)

    const systemInstruction = buildInterviewerPrompt({
      template: settings.interviewerTemplate,
      language: config.interviewLanguage,
      durationMinutes: config.duration,
      companyBrief: brief.company_brief,
      styleProfile: brief.interview_style_profile,
      plan: plan.interview_plan,
      stressMode: config.stressMode,
      extraInstructions: settings.extraInstructions,
    })

    try {
      const brokerStatus = await getVoiceBrokerStatus()
      if (attempt.signal.aborted) return
      if (interviewerRef.provider === 'openai' && !brokerStatus.openai) throw new Error(t.missingOpenAi)
      if (interviewerRef.provider === 'gemini' && !brokerStatus.gemini) throw new Error(t.missingGemini)
      const session = await startVoiceSession(interviewerRef, {
        signal: attempt.signal,
        turnMode: config.turnMode,
        sensitivity: config.sensitivity,
        model: interviewerRef.model,
        voiceName: config.voiceName,
        systemInstruction,
        language: config.interviewLanguage,
        durationMinutes: config.duration,
        reasoningMode: config.voiceReasoningMode,
        expressiveness: config.voiceExpressiveness,
      }, {
        onOpen: () => { if (!attempt.signal.aborted) setConnected(true) },
        onDetectorReady: ready => { if (!attempt.signal.aborted) setDetector(ready) },
        onTurnPhase: phase => {
          if (!attempt.signal.aborted) { setTurn(phase); setEmptyAnswer(false); setLevel(0) }
        },
        onAudioLevel: value => { if (!attempt.signal.aborted) setLevel(value) },
        onTranscript: (role, text) => {
          if (attempt.signal.aborted) return
          const entry: TranscriptEntry = { role, text, at: Date.now() }
          transcriptRef.current.push(entry)
        },
        onUsage: (delta) => {
          if (attempt.signal.aborted) return
          voiceUsageRef.current = addVoiceUsage(voiceUsageRef.current, delta)
          setVoiceCost(voiceCostUsd(interviewerRef, voiceUsageRef.current))
        },
        onEndRequested: (delaySec) => {
          // Espera o áudio da despedida terminar antes de encerrar
          setTimeout(() => { if (!attempt.signal.aborted) finish() }, (delaySec + 1.5) * 1000)
        },
        onError: (msg) => {
          if (!attempt.signal.aborted && !finishedRef.current) {
            setConnected(false)
            setError(formatAppError(msg, settings.uiLanguage, t.connectFailed))
          }
        },
        onClose: () => { if (!attempt.signal.aborted) setConnected(false) },
      })
      if (attempt.signal.aborted) session.stop()
      else sessionRef.current = session
    } catch (e) {
      if (!attempt.signal.aborted) setError(formatAppError(e, settings.uiLanguage, t.connectFailed))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    // Adia connect() para fora do corpo do efeito: evita setState síncrono no
    // effect (cascading renders) e satisfaz react-hooks/set-state-in-effect.
    const id = window.setTimeout(() => void connect(), 0)
    return () => {
      window.clearTimeout(id)
      stopAttempt()
    }
  }, [connect, stopAttempt])

  // Timer (permite até 5 min de overtime) — congela durante a pausa
  useEffect(() => {
    if (!connected || paused || timeLeft <= -300) return
    const id = setInterval(() => setTimeLeft((t) => t - 1), 1000)
    return () => clearInterval(id)
  }, [connected, paused, timeLeft])

  const toggleMute = () => {
    const next = !muted
    setMuted(next)
    sessionRef.current?.setMuted(next)
  }

  const togglePause = () => {
    const next = !paused
    setPaused(next)
    // The provider session remains alive; only microphone and playback are suspended.
    sessionRef.current?.setPaused(next)
  }

  const formatTime = (s: number) => {
    const neg = s < 0
    const abs = Math.abs(s)
    return `${neg ? '+' : ''}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`
  }

  const overtime = timeLeft <= 0
  const lowTime = timeLeft > 0 && timeLeft < 300
  const totalBrl = formatBrl(previousCostUsd + voiceCost, settings.usdToBrl)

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

      <StudioOrb paused={paused} level={level} label={config.voiceName + " · " + (modelInfo(interviewerRef)?.label ?? interviewerRef.model)} />

      <div className="text-center">
        <h2 role="status" className="text-2xl font-bold">
          {error ? t.connectFailed : !connected ? t.connecting : paused ? t.paused : turn === 'speaking' ? t.speaking : turn === 'listening' ? t.yourTurn : t.waitingTurn}
        </h2>
        <p className="text-slate-400 mt-1 text-sm max-w-md">
          {paused
            ? t.pausedBody
            : muted ? t.unmute : !connected ? t.listenHint : turn === 'speaking' ? (manual ? t.interruptHint : detector ? t.voiceInterruptHint : detector === false ? t.detectorFailed : t.detectorLoading)
              : turn === 'listening' ? (manual ? t.manualHint : t.automaticHint) : t.waitingAudio}
          {!paused && overtime && t.overtime}
        </p>
      </div>

      {error && (
        <Card className="p-5 border-red-500/40 bg-red-950/30 max-w-md text-center space-y-3">
          <div role="alert" className="flex items-center justify-center gap-2 text-red-300 font-medium text-sm">
            <AlertCircle className="w-5 h-5 shrink-0" />
            {error}
          </div>
          <Button variant="danger" onClick={() => void connect()}>
            <span className="flex items-center gap-2"><RefreshCw className="w-4 h-4" /> {t.retry}</span>
          </Button>
          <Button variant="secondary" onClick={finish}>{t.end}</Button>
        </Card>
      )}

      {connected && !error && !paused && ((turn === 'speaking' && (manual || !detector)) || (manual && turn === 'listening')) && (
        <div className="flex flex-col items-center gap-2">
          {turn === 'speaking'
            ? <Button disabled={muted} onClick={() => sessionRef.current?.interruptInterviewer?.()}>
                <span className="flex items-center gap-2"><Hand className="w-4 h-4" />{t.takeFloor}</span>
              </Button>
            : <Button onClick={() => setEmptyAnswer(!sessionRef.current?.submitAnswer?.())}>
                <span className="flex items-center gap-2"><Check className="w-4 h-4" />{t.submitAnswer}</span>
              </Button>}
          {emptyAnswer && <p role="status" className="text-sm text-amber-200">{t.emptyAnswer}</p>}
        </div>
      )}
      {!error && (
        <div className="flex flex-wrap gap-4 justify-center items-center">
          <button
            onClick={toggleMute}
            disabled={paused || !connected}
            aria-pressed={muted}
            aria-label={muted ? t.unmute : t.mute}
            title={muted ? t.unmute : t.mute}
            className={`p-4 rounded-full border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
              muted ? 'bg-red-500/20 border-red-500/50 text-red-300' : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
            }`}
          >
            {muted ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
          </button>
          <Button
            onClick={togglePause}
            disabled={!connected}
            variant="primary"
            className="rounded-full px-6"
          >
            <span className="flex items-center gap-2">
              {paused ? <><Play className="w-5 h-5" /> {t.resume}</> : <><Pause className="w-5 h-5" /> {t.pause}</>}
            </span>
          </Button>
          <Button variant="danger" onClick={finish} className="rounded-full px-6">
            <span className="flex items-center gap-2"><PhoneOff className="w-5 h-5" /> {t.end}</span>
          </Button>
        </div>
      )}

      {/* Bloco de anotações — disponível durante a pausa */}
      {paused && (
        <Card className="w-full p-4 border-amber-500/30 bg-amber-950/10 space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-300/90">
            <NotebookPen className="w-4 h-4" /> {t.notes}
          </div>
          <textarea
            autoFocus
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t.notesPlaceholder}
            className="w-full h-32 resize-y bg-slate-950/60 border border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-100 placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-amber-500/50"
          />
        </Card>
      )}
    </div>
  )
}
