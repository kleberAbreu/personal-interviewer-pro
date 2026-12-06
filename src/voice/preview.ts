import type { Language, ModelRef, VoiceExpressiveness, VoiceReasoningMode } from '../types'
import type { VoiceSession } from './types'
import { PcmPlayer, b64Decode } from './audio'
import { getVoiceBrokerStatus, requestOpenAiClientSecret } from './broker'

export interface PreviewOptions {
  model: ModelRef
  voice: string
  language: Language
  reasoning: VoiceReasoningMode
  expressiveness: VoiceExpressiveness
}

export type PreviewState = 'idle' | 'loading' | 'playing' | 'missing-key' | 'error'

const lines = {
  'pt-BR': 'Olá! Que bom ter você aqui. Vamos conversar sobre sua experiência profissional.',
  'en-US': 'Hello! It’s great to have you here. Let’s talk about your professional experience.',
}

// One receive-only turn. No draft, résumé, saved prompt or transcript enters this session.
export function previewVoice(options: PreviewOptions, notify: (state: PreviewState) => void) {
  const { model, voice, language, reasoning, expressiveness } = options
  const controller = new AbortController()
  const { signal } = controller
  let session: VoiceSession | undefined
  // Unlock playback during the click, including on browsers with strict autoplay rules.
  const player = new PcmPlayer()
  player.resume()
  let socket: WebSocket | undefined
  let playing = false
  let timer = setTimeout(() => finish('error'), 45000)

  function finish(state: PreviewState) {
    if (signal.aborted) return
    controller.abort()
    clearTimeout(timer)
    socket?.close()
    session?.stop()
    player.close()
    notify(state)
  }

  async function connect() {
    const status = await getVoiceBrokerStatus()
    if (signal.aborted) return
    if (model.provider === 'openai' ? !status.openai : !status.gemini) return finish('missing-key')
    const instruction = language === 'pt-BR'
      ? 'Leia somente a frase a seguir em português brasileiro, com tom natural e profissional. Pare ao final.'
      : 'Read only the following sentence in American English in a natural professional tone. Stop at the end.'
    const systemInstruction = instruction + '\n' + lines[language]
    const start = () => {
      if (signal.aborted || playing) return
      playing = true
      notify('playing')
    }
    const end = (remaining: number) => {
      if (signal.aborted) return
      clearTimeout(timer)
      timer = setTimeout(() => finish(playing ? 'idle' : 'error'), remaining * 1000 + 300)
    }
    if (model.provider === 'openai') {
      // The short-lived credential binds the selected voice. PCM needs no WebRTC negotiation.
      const secret = await requestOpenAiClientSecret(model.model, voice)
      if (signal.aborted) return
      const ws = new WebSocket('wss://api.openai.com/v1/realtime?model=' + encodeURIComponent(model.model),
        ['realtime', 'openai-insecure-api-key.' + secret.value])
      socket = ws
      let complete = false
      ws.onopen = () => {
        if (!signal.aborted) ws.send(JSON.stringify({
          type: 'response.create', response: { instructions: systemInstruction, output_modalities: ['audio'] },
        }))
      }
      ws.onmessage = event => {
        if (signal.aborted || complete) return
        try {
          const data = JSON.parse(event.data)
          if (data.type === 'response.output_audio.delta') {
            player.playPcm16(b64Decode(data.delta))
            start()
          } else if (data.type === 'response.done' && data.response?.status === 'completed') {
            complete = true
            ws.close()
            end(player.remainingSeconds())
          } else if (data.type === 'error' || data.type === 'response.done') finish('error')
        } catch {
          finish('error')
        }
      }
      ws.onclose = ws.onerror = () => { if (!complete) finish('error') }
      return
    }
    const { startVoiceSession } = await import('./index')
    if (signal.aborted) return
    const noop = () => {}
    const connected = await startVoiceSession(model, {
      model: model.model, voiceName: voice, language, reasoningMode: reasoning, expressiveness,
      systemInstruction, playback: player,
      // The broker accepts 15, 30 or 45 minutes for token validity. Playback ends after one line.
      durationMinutes: 15, captureMic: false, enableEndTool: false, kickoff: false, signal,
    }, {
      onOpen: noop, onAudioLevel: noop, onTranscript: noop, onUsage: noop,
      onPlaybackStart: start, onPlaybackEnd: end,
      onEndRequested: () => finish('idle'),
      onClose: () => finish(playing ? 'idle' : 'error'),
      onError: () => finish('error'),
    })
    if (signal.aborted) return connected.stop()
    session = connected
    connected.sendText(lines[language])
  }

  notify('loading')
  void connect().catch(() => finish('error'))
  return () => finish('idle')
}
