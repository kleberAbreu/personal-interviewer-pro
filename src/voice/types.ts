import type { Language, Sensitivity, TurnMode, VoiceExpressiveness, VoiceReasoningMode, VoiceUsage } from '../types'

export interface VoiceSessionOptions {
  model: string
  voiceName: string
  systemInstruction: string
  language: Language
  durationMinutes: number
  reasoningMode: VoiceReasoningMode
  expressiveness: VoiceExpressiveness
  /**
   * Captura o microfone do usuário (default true). No modo espectador é false:
   * a "voz" da candidata entra como texto via VoiceSession.sendText.
   */
  captureMic?: boolean
  turnMode?: TurnMode
  sensitivity?: Sensitivity
  signal?: AbortSignal
  playback?: import('./audio').PcmPlayer
  /** Envia o kickoff inicial pedindo para o modelo começar (default true). */
  kickoff?: boolean
  /** Registra a tool end_interview (default true). Sessão da candidata dual-live usa false. */
  enableEndTool?: boolean
}

export interface VoiceCallbacks {
  onOpen: () => void
  onDetectorReady?: (ready: boolean) => void
  onTurnPhase?: (phase: import('./interviewTurns').TurnPhase) => void
  onAudioLevel: (level: number) => void
  onTranscript: (role: 'interviewer' | 'candidate', text: string) => void
  /** Fim de um turno de fala do modelo (transcrições já emitidas). Usado pelo modo espectador. */
  onTurnComplete?: () => void
  onPlaybackStart?: () => void
  onPlaybackEnd?: (remainingSeconds: number) => void
  /** Bytes PCM16 24kHz do áudio falado pelo modelo (para roteamento dual-live). */
  onAudioChunk?: (pcm24kBytes: Uint8Array) => void
  /** Modelo pediu encerramento (tool end_interview). delaySec = áudio restante a tocar. */
  onEndRequested: (delaySec: number) => void
  onError: (message: string) => void
  onClose: () => void
  /** Token usage since the previous callback. */
  onUsage: (delta: VoiceUsage) => void
}

export interface VoiceSession {
  interruptInterviewer?: () => void
  submitAnswer?: () => boolean
  setMuted: (muted: boolean) => void
  /** Pausa/retoma sem perder contexto: não envia microfone e suspende o áudio. */
  setPaused: (paused: boolean) => void
  /** Envia um turno de TEXTO como se fosse a fala do candidato (modo espectador). */
  sendText: (text: string) => void
  /** Envia áudio PCM16 16kHz como input realtime (roteamento dual-live). */
  sendAudio: (pcm16kBytes: Uint8Array) => void
  stop: () => void
}
