import { candidatePrompt } from '../config/prompts'
import type { TranscriptEntry } from '../types'
import { resamplePcm16 } from './audio'
import { startGeminiLive } from './geminiLive'
import type { SpectatorCallbacks, SpectatorOptions, SpectatorSession } from './spectator'
import type { VoiceSession } from './types'

// Engine B (EXPERIMENTAL): duas sessões Gemini Live conversando áudio-a-áudio.
//
//   Entrevistador (Live) ──24kHz──► resample 16kHz ──► input da Candidata (Live)
//   Candidata (Live)     ──24kHz──► resample 16kHz ──► input do Entrevistador
//
// Você ouve os dois players locais. A transcrição vem SOMENTE da sessão do
// entrevistador (output = entrevistador, input = candidata), evitando duplicatas.
// A candidata usa o MESMO modelo Live do entrevistador, com voz própria e a
// persona do CV. Custos: ambas as saídas de áudio são reportadas; o áudio
// roteado conta como input na sessão que o recebe.

export async function startDualLiveSession(
  opts: SpectatorOptions,
  cb: SpectatorCallbacks,
): Promise<SpectatorSession> {
  opts.signal?.throwIfAborted()
  const transcript: TranscriptEntry[] = []
  let interviewer: VoiceSession | null = null
  let candidate: VoiceSession | null = null
  let stopped = false
  let ended = false
  let paused = false
  const queued: Array<{ target: VoiceSession; bytes: Uint8Array }> = []
  const controller = new AbortController()
  const { signal } = controller

  function stop() {
    if (stopped) return
    ended = true
    queued.length = 0
    opts.signal?.removeEventListener('abort', stop)
    interviewer?.stop()
    candidate?.stop()
    stopped = true
    controller.abort()
  }
  function fail(message: string) {
    if (ended) return
    stop()
    cb.onError(message)
  }
  opts.signal?.addEventListener('abort', stop, { once: true })

  async function connect(...args: Parameters<typeof startGeminiLive>) {
    try {
      const session = await startGeminiLive(...args)
      if (stopped) {
        session.stop()
        signal.throwIfAborted()
      }
      return session
    } catch (error) {
      stop()
      throw error
    }
  }

  cb.onPhase('connecting')

  // Suspending the local players alone would let both providers keep talking.
  function relay(target: VoiceSession | null, audio: Uint8Array) {
    if (!target || ended) return
    const bytes = resamplePcm16(audio, 24000, 16000)
    if (paused) queued.push({ target, bytes })
    else target.sendAudio(bytes)
  }

  // Quem emitiu áudio por último está "falando".
  const markSpeaking = (who: 'interviewer-speaking' | 'candidate-speaking') => {
    if (stopped || ended) return
    cb.onPhase(who)
  }

  const candidateSystem = candidatePrompt({
    language: opts.config.interviewLanguage,
    area: opts.config.customArea || opts.config.area,
    interviewType: opts.config.interviewType,
    stressMode: opts.config.stressMode,
    jobDescription: opts.config.jobDescription,
    cvText: opts.config.cvText,
  })

  // Sessão da CANDIDATA: sem kickoff, sem tool de encerramento, sem microfone.
  // Ignoramos as transcrições dela (a sessão do entrevistador cobre os dois lados).
  candidate = await connect({
    signal,
    model: opts.interviewerRef.model,
    voiceName: opts.candidateVoice,
    systemInstruction: candidateSystem,
    language: opts.config.interviewLanguage,
    durationMinutes: opts.config.duration,
    reasoningMode: opts.config.voiceReasoningMode,
    expressiveness: opts.config.voiceExpressiveness,
    captureMic: false,
    kickoff: false,
    enableEndTool: false,
  }, {
    onOpen: () => {},
    onAudioLevel: () => {},
    onTranscript: () => {},
    onAudioChunk: (bytes) => {
      if (ended) return
      markSpeaking('candidate-speaking')
      // Voz da candidata vira input de áudio do entrevistador.
      relay(interviewer, bytes)
    },
    onUsage: cb.onUsage,
    onEndRequested: () => {},
    onError: fail,
    onClose: () => fail('GEMINI_CONNECTION_LOST'),
  })

  // Sessão do ENTREVISTADOR: idêntica ao modo normal, mas sem microfone.
  interviewer = await connect({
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
    onTranscript: (role, text) => {
      if (stopped) return
      const entry = { role, text, at: Date.now() }
      transcript.push(entry)
      cb.onTranscript(entry)
    },
    onAudioChunk: (bytes) => {
      if (ended) return
      markSpeaking('interviewer-speaking')
      // Voz do entrevistador vira input de áudio da candidata.
      relay(candidate, bytes)
    },
    onUsage: cb.onUsage,
    onEndRequested: (delaySec) => {
      ended = true
      cb.onPhase('ended')
      cb.onEndRequested(delaySec)
    },
    onError: fail,
    onClose: () => fail('GEMINI_CONNECTION_LOST'),
  })

  return {
    setPaused: (next) => {
      if (ended || paused === next) return
      paused = next
      interviewer?.setPaused(paused)
      candidate?.setPaused(paused)
      if (!paused) for (const { target, bytes } of queued.splice(0)) target.sendAudio(bytes)
    },
    // Dual-live não tem turno discreto para re-tentar; a conversa é contínua.
    retryCandidate: () => {},
    getTranscript: () => [...transcript],
    stop,
  }
}
