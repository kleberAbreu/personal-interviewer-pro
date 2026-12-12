import { supportsVoiceReasoning, VOICE_REASONING_EFFORT } from '../config/models'
import { MicCapture, PcmPlayer, b64Decode, b64Encode, floatTo16BitPcmBytes, resamplePcm16 } from './audio'
import type { VoiceUsage } from '../types'
import { requestOpenAiClientSecret } from './broker'
import type { VoiceCallbacks, VoiceSession, VoiceSessionOptions } from './types'
import { InterviewTurns } from './interviewTurns'

type JsonObject = Record<string, unknown>

function asObject(value: unknown): JsonObject {
  return value && typeof value === 'object' ? value as JsonObject : {}
}

function number(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

export function parseOpenAiUsage(event: unknown): VoiceUsage | null {
  const response = asObject(asObject(event).response)
  const usage = asObject(response.usage)
  if (!Object.keys(usage).length) return null

  const inputDetails = asObject(usage.input_token_details ?? usage.input_tokens_details)
  const outputDetails = asObject(usage.output_token_details ?? usage.output_tokens_details)
  const inputTotal = number(usage.input_tokens)
  const outputTotal = number(usage.output_tokens)
  const inputAudio = number(inputDetails.audio_tokens)
  const outputAudio = number(outputDetails.audio_tokens)

  return {
    inputAudioTokens: inputAudio,
    outputAudioTokens: outputAudio,
    inputTextTokens: number(inputDetails.text_tokens) || Math.max(0, inputTotal - inputAudio),
    outputTextTokens: number(outputDetails.text_tokens) || Math.max(0, outputTotal - outputAudio),
    cachedInputTokens: number(inputDetails.cached_tokens),
    estimated: false,
  }
}

function sessionUpdate(opts: VoiceSessionOptions) {
  const modelRef = { provider: 'openai' as const, model: opts.model }
  return {
    type: 'session.update',
    session: {
      type: 'realtime',
      instructions: opts.systemInstruction,
      output_modalities: ['audio'],
      ...(supportsVoiceReasoning(modelRef)
        ? { reasoning: { effort: VOICE_REASONING_EFFORT[opts.reasoningMode] } }
        : {}),
      audio: {
        input: {
          format: { type: 'audio/pcm', rate: 24000 },
          turn_detection: opts.captureMic === false || opts.turnMode === 'manual' ? null : {
            type: 'semantic_vad', eagerness: 'low', create_response: true, interrupt_response: false,
          },
          transcription: { model: 'gpt-transcribe' },
        },
        output: { format: { type: 'audio/pcm', rate: 24000 }, voice: opts.voiceName },
      },
      ...(opts.enableEndTool === false ? {} : {
        tools: [{
          type: 'function',
          name: 'end_interview',
          description: 'Call immediately after the final goodbye when the interview is complete.',
          parameters: { type: 'object', properties: {}, additionalProperties: false },
        }],
      }),
    },
  }
}

// Send PCM over the same TLS WebSocket as control events. Networks that cannot
// establish a WebRTC media path can still carry both sides of the conversation.
export async function startOpenAiRealtime(opts: VoiceSessionOptions, cb: VoiceCallbacks): Promise<VoiceSession> {
  opts.signal?.throwIfAborted()
  const mic = new MicCapture()
  const player = new PcmPlayer()
  player.resume()
  let socket: WebSocket | undefined
  let ready = false
  let closed = false
  let paused = false
  let muted = false
  let endRequested = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let lastMeter = 0
  let inputSeconds = 0
  let outputSeconds = 0
  let currentAudio: { id: string; index: number; seconds: number } | undefined
  const turns = opts.captureMic === false ? undefined : new InterviewTurns(opts.turnMode ?? 'automatic', cb.onTurnPhase, 24000, opts.sensitivity, quiet => player.duck(quiet), cb.onDetectorReady)
  player.onDrained = () => turns?.drained()
  let generating = false
  let responseId: string | undefined
  let skippedResponse: string | undefined
  let skippedItem: string | undefined
  let cancelEvent = ''
  function interrupt() {
    if (closed || paused || muted || !currentAudio || !turns?.takeFloor()) return
    skippedResponse = responseId
    skippedItem = currentAudio.id
    const remaining = player.remainingSeconds()
    player.interrupt()
    if (generating && responseId) {
      cancelEvent = 'cancel_' + responseId
      send({ type: 'response.cancel', response_id: responseId, event_id: cancelEvent })
    }
    if (remaining > 0) send({ type: 'conversation.item.truncate', item_id: currentAudio.id, content_index: currentAudio.index,
      audio_end_ms: Math.floor(Math.max(0, currentAudio.seconds - remaining) * 1000) })
  }
  let resolveReady!: () => void
  let rejectReady!: (reason: Error) => void
  const handshake = new Promise<void>((resolve, reject) => { resolveReady = resolve; rejectReady = reject })

  function send(event: unknown) {
    if (socket?.readyState === WebSocket.OPEN && !closed) socket.send(JSON.stringify(event))
  }
  function close() {
    if (closed) return
    closed = true
    clearTimeout(timer)
    opts.signal?.removeEventListener('abort', abort)
    mic.stop()
    turns?.close()
    player.close()
    socket?.close()
  }
  function fail(message: string) {
    if (closed) return
    close()
    if (ready) cb.onError(message)
    else rejectReady(new Error(message))
  }
  function abort() {
    close()
    rejectReady(new DOMException('Connection cancelled', 'AbortError'))
  }
  function timeout(ms: number, code: string) {
    clearTimeout(timer)
    timer = setTimeout(() => fail(code), ms)
  }
  function finishInterview() {
    if (!endRequested) {
      endRequested = true
      cb.onEndRequested(player.remainingSeconds())
    }
  }
  function handle(event: JsonObject) {
    switch (event.type) {
      case 'session.created':
        send(sessionUpdate(opts))
        break
      case 'session.updated':
        if (ready) break
        ready = true
        clearTimeout(timer)
        resolveReady()
        cb.onOpen()
        if (opts.kickoff === false) turns?.end(0)
        if (opts.kickoff !== false) {
          timeout(30000, 'VOICE_NO_AUDIO')
          send({ type: 'response.create' })
        }
        break
      case 'response.created':
        responseId = String(asObject(event.response).id)
        generating = true
        currentAudio = undefined
        turns?.wait()
        break
      case 'response.output_audio.delta': {
        if ((skippedItem && event.item_id === skippedItem) || (skippedResponse && event.response_id === skippedResponse)) break
        turns?.playback()
        clearTimeout(timer)
        const bytes = b64Decode(String(event.delta))
        const seconds = bytes.length / 48000
        if (!currentAudio || currentAudio.id !== event.item_id) {
          currentAudio = { id: String(event.item_id), index: number(event.content_index), seconds: 0 }
        }
        currentAudio.seconds += seconds
        outputSeconds += seconds
        player.playPcm16(bytes)
        cb.onAudioChunk?.(bytes)
        break
      }
      case 'response.output_audio_transcript.done':
      case 'conversation.item.input_audio_transcription.completed':
        if (typeof event.transcript === 'string' && event.transcript.trim()) {
          cb.onTranscript(event.type.startsWith('response.') ? 'interviewer' : 'candidate', event.transcript.trim())
        }
        break
      case 'response.function_call_arguments.done':
        if ((!skippedResponse || event.response_id !== skippedResponse) && event.name === 'end_interview') finishInterview()
        break
      case 'response.done': {
        const response = asObject(event.response)
        cb.onUsage(parseOpenAiUsage(event) ?? { inputAudioTokens: Math.round(inputSeconds * 10),
          outputAudioTokens: Math.round(outputSeconds * 20), inputTextTokens: 0, outputTextTokens: 0, cachedInputTokens: 0, estimated: true })
        inputSeconds = outputSeconds = 0
        if (skippedResponse && response.id === skippedResponse) {
          if (responseId === response.id) generating = false
          break
        }
        generating = false
        turns?.end(player.remainingSeconds())
        if (response.status === 'failed') {
          fail(String(asObject(asObject(response.status_details).error).message || 'VOICE_NO_AUDIO'))
          break
        }
        if (Array.isArray(response.output) && response.output.some(item => asObject(item).name === 'end_interview')) finishInterview()
        if (response.status !== 'cancelled' && !endRequested && cb.onTurnComplete) {
          player.afterPlayback(cb.onTurnComplete)
        }
        break
      }
      case 'error':
        // Generation can finish on the server just before the user clicks.
        if (cancelEvent && asObject(event.error).event_id === cancelEvent && asObject(event.error).code === 'response_cancel_not_active') break
        fail(String(asObject(event.error).message || 'VOICE_CONNECTION_LOST'))
        break
    }
  }

  async function connect() {
    if (opts.captureMic !== false) {
      timeout(45000, 'VOICE_MIC_TIMEOUT')
      await mic.start(24000, (samples, seconds) => {
        if (!ready || closed || muted || paused || !turns) return
        const audio = turns.microphone(samples, interrupt)
        if (!audio) return
        const originalLength = samples.length
        samples = audio
        seconds += (audio.length - originalLength) / 24000
        turns.record(samples, seconds)
        if (performance.now() - lastMeter > 80) {
          lastMeter = performance.now()
          cb.onAudioLevel(Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length))
        }
        if (socket && socket.bufferedAmount > 192000) return fail('VOICE_CONNECTION_LOST')
        inputSeconds += seconds
        send({ type: 'input_audio_buffer.append', audio: b64Encode(floatTo16BitPcmBytes(samples)) })
      })
      if (closed) return
    }
    timeout(30000, 'VOICE_CONNECT_TIMEOUT')
    const secret = await requestOpenAiClientSecret(opts.model, opts.voiceName)
    if (closed) return
    if (secret.expiresAt <= Date.now() / 1000) throw new Error('VOICE_CREDENTIAL_EXPIRED')
    socket = new WebSocket('wss://api.openai.com/v1/realtime?model=' + encodeURIComponent(opts.model),
      ['realtime', 'openai-insecure-api-key.' + secret.value])
    socket.onmessage = raw => {
      if (closed) return
      try { handle(JSON.parse(raw.data)) } catch { fail('VOICE_CONNECTION_LOST') }
    }
    socket.onclose = socket.onerror = () => fail('VOICE_CONNECTION_LOST')
  }
  opts.signal?.addEventListener('abort', abort, { once: true })
  void connect().catch(e => fail(e?.name === 'NotAllowedError' ? 'VOICE_MIC_DENIED'
    : e?.name === 'NotFoundError' ? 'VOICE_MIC_MISSING' : String(e?.message || 'VOICE_CONNECTION_LOST')))
  await handshake
  return {
    interruptInterviewer: interrupt,
    submitAnswer: () => {
      if (closed || paused || !turns?.submit()) return false
      send({ type: 'input_audio_buffer.commit' })
      send({ type: 'response.create' })
      return true
    },
    setMuted: value => { turns?.resetDetection(); muted = value; mic.muted = muted || paused },
    setPaused: value => {
      turns?.resetDetection()
      paused = value
      mic.muted = muted || paused
      if (paused) player.pause()
      else player.resume()
    },
    sendText: text => {
      send({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } })
      send({ type: 'response.create' })
    },
    sendAudio: pcm => { if (!paused) send({ type: 'input_audio_buffer.append', audio: b64Encode(resamplePcm16(pcm, 16000, 24000)) }) },
    stop: () => { if (!closed) { close(); cb.onClose() } },
  }
}
