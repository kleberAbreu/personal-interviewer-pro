import { runCandidateTurn } from '../agents/candidate'
import { ttsCostUsd } from '../services/cost'
import type { ApiKeys, InterviewConfig, ModelRef, TranscriptEntry, VoiceUsage } from '../types'
import { startVoiceSession } from './index'
import { TtsSpeaker } from './tts'
import type { VoiceSession } from './types'

// Orquestrador do modo espectador (IA vs IA):
//
//   Entrevistador (Gemini Live) fala em áudio → turnComplete
//        → Candidata (LLM via OpenRouter) gera a resposta em texto
//        → TTS fala a resposta para o usuário ouvir
//        → o texto entra na sessão Live como fala do candidato
//        → entrevistador continua … até chamar end_interview.

export type SpectatorPhase =
  | 'connecting'
  | 'interviewer-speaking'
  | 'thinking'
  | 'candidate-speaking'
  | 'failed'
  | 'ended'

export interface SpectatorOptions {
  signal?: AbortSignal
  config: InterviewConfig
  keys: ApiKeys
  /** Modelo do entrevistador (Gemini Live). */
  interviewerRef: ModelRef
  /** Modelo da candidata (OpenRouter). */
  candidateRef: ModelRef
  /** Prompt do entrevistador já montado (buildInterviewerPrompt). */
  systemInstruction: string
  ttsModel: string
  candidateVoice: string
}

export interface SpectatorCallbacks {
  onPhase: (phase: SpectatorPhase) => void
  onTranscript: (entry: TranscriptEntry) => void
  /** Custo incremental da candidata (tokens LLM + áudio TTS), em USD. */
  onCandidateCost: (usd: number) => void
  /** Structured voice usage from the interviewer session. */
  onUsage: (delta: VoiceUsage) => void
  onError: (message: string) => void
  /** Entrevistador encerrou via tool end_interview. delaySec = áudio restante. */
  onEndRequested: (delaySec: number) => void
  onClose: () => void
}

export interface SpectatorSession {
  setPaused: (paused: boolean) => void
  /** Re-tenta o turno da candidata após uma falha (phase 'failed'). */
  retryCandidate: () => void
  getTranscript: () => TranscriptEntry[]
  stop: () => void
}

export async function startSpectatorSession(
  opts: SpectatorOptions,
  cb: SpectatorCallbacks,
): Promise<SpectatorSession> {
  opts.signal?.throwIfAborted()
  const transcript: TranscriptEntry[] = []
  const tts = new TtsSpeaker()
  const controller = new AbortController()
  const { signal } = controller
  let voice: VoiceSession | null = null
  let stopped = false
  let ended = false
  let responding = false
  let paused = false
  let resumeTurn: (() => void) | undefined

  function stop() {
    if (stopped) return
    opts.signal?.removeEventListener('abort', stop)
    // Keep accepting the final synchronous transcript until the adapter stops.
    ended = true
    voice?.stop()
    stopped = true
    controller.abort()
    tts.close()
    resumeTurn?.()
  }
  opts.signal?.addEventListener('abort', stop, { once: true })

  async function waitForResume() {
    while (paused && !ended) await new Promise<void>(resolve => { resumeTurn = resolve })
  }

  cb.onPhase('connecting')

  const pushEntry = (role: TranscriptEntry['role'], text: string) => {
    const entry: TranscriptEntry = { role, text, at: Date.now() }
    transcript.push(entry)
    cb.onTranscript(entry)
  }

  // Turno da candidata: LLM → transcrição → TTS (ouvinte) → texto na sessão Live.
  const respond = async () => {
    if (stopped || ended || responding) return
    const last = transcript[transcript.length - 1]
    if (!last || last.role !== 'interviewer') return

    responding = true
    try {
      await waitForResume()
      if (ended) return
      cb.onPhase('thinking')
      const result = await runCandidateTurn(opts.config, transcript, opts.candidateRef, opts.keys, signal)
      if (stopped || ended) return
      cb.onCandidateCost(result.costUsd)
      await waitForResume()
      if (ended) return
      pushEntry('candidate', result.data)

      cb.onPhase('candidate-speaking')
      try {
        const seconds = await tts.speak({
          model: opts.ttsModel,
          voiceName: opts.candidateVoice,
          text: result.data,
        }, signal)
        if (!ended) cb.onCandidateCost(ttsCostUsd(seconds, opts.ttsModel))
      } catch {
        // TTS é só para os SEUS ouvidos: se falhar, a entrevista segue sem a voz.
        if (!ended) console.warn('[spectator] Candidate playback unavailable.')
      }

      await waitForResume()
      if (stopped || ended) return
      voice?.sendText(result.data)
      cb.onPhase('interviewer-speaking')
    } catch (e) {
      if (ended) return
      cb.onPhase('failed')
      cb.onError(e instanceof Error ? e.message : 'CANDIDATE_RESPONSE_FAILED')
    } finally {
      responding = false
    }
  }

  voice = await startVoiceSession(opts.interviewerRef, {
    signal,
    model: opts.interviewerRef.model,
    voiceName: opts.config.voiceName,
    systemInstruction: opts.systemInstruction,
    language: opts.config.interviewLanguage,
    durationMinutes: opts.config.duration,
    reasoningMode: opts.config.voiceReasoningMode,
    expressiveness: opts.config.voiceExpressiveness,
    captureMic: false,
  }, {
    onOpen: () => { if (!stopped) cb.onPhase('interviewer-speaking') },
    onAudioLevel: () => {},
    onTranscript: (role, text) => { if (!stopped) pushEntry(role, text) },
    onTurnComplete: () => { void respond() },
    onUsage: cb.onUsage,
    onEndRequested: (delaySec) => {
      ended = true
      cb.onPhase('ended')
      cb.onEndRequested(delaySec)
    },
    onError: (message) => {
      if (ended) return
      stop()
      cb.onPhase('ended')
      cb.onError(message)
    },
    onClose: () => { if (!ended) cb.onClose() },
  }).catch(error => {
    stop()
    throw error
  })
  if (stopped) {
    voice.stop()
    signal.throwIfAborted()
  }

  return {
    setPaused: (next) => {
      paused = next
      voice?.setPaused(paused)
      if (paused) tts.pause()
      else {
        tts.resume()
        resumeTurn?.()
        resumeTurn = undefined
      }
    },
    retryCandidate: () => { void respond() },
    getTranscript: () => [...transcript],
    stop,
  }
}
