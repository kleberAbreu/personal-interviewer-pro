import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseOpenAiUsage, startOpenAiRealtime } from './openaiRealtime'

describe('OpenAI Realtime usage parser', () => {
  it('extracts GA audio, text, and cached usage', () => {
    expect(parseOpenAiUsage({
      response: {
        usage: {
          input_tokens: 140,
          output_tokens: 90,
          input_token_details: { audio_tokens: 100, text_tokens: 40, cached_tokens: 20 },
          output_token_details: { audio_tokens: 80, text_tokens: 10 },
        },
      },
    })).toEqual({
      inputAudioTokens: 100,
      outputAudioTokens: 80,
      inputTextTokens: 40,
      outputTextTokens: 10,
      cachedInputTokens: 20,
      estimated: false,
    })
  })

  it('returns null when response.done has no usage', () => {
    expect(parseOpenAiUsage({ response: {} })).toBeNull()
  })
})

const mocks = vi.hoisted(() => ({
  secret: vi.fn(), mic: { start: vi.fn(), stop: vi.fn(), muted: false },
  player: { duck: vi.fn(), resume: vi.fn(), playPcm16: vi.fn(), pause: vi.fn(), remainingSeconds: vi.fn(), interrupt: vi.fn(), close: vi.fn() },
}))
vi.mock('./broker', () => ({ requestOpenAiClientSecret: mocks.secret }))
vi.mock('./silero', () => ({ loadSilero: async () => () => async () => 0.99 }))
vi.mock('./audio', async importOriginal => ({
  ...await importOriginal<typeof import('./audio')>(),
  MicCapture: class { constructor() { return mocks.mic } },
  PcmPlayer: class { constructor() { return mocks.player } },
}))

class Socket {
  static OPEN = 1
  static latest: Socket | undefined
  readyState = 1
  bufferedAmount = 0
  sent: string[] = []
  onmessage?: (e: { data: string }) => void
  onclose?: () => void
  constructor() { Socket.latest = this }
  close = vi.fn()
  send(s: string) { this.sent.push(s) }
  receive(e: object) { this.onmessage?.({ data: JSON.stringify(e) }) }
  events() { return this.sent.map(s => JSON.parse(s)) }
}

function start(signal?: AbortSignal, turnMode: 'automatic' | 'manual' = 'automatic') {
  vi.stubGlobal('WebSocket', Socket)
  mocks.secret.mockResolvedValue({ value: 'temporary', expiresAt: Date.now() / 1000 + 60 })
  const cb = { onOpen: vi.fn(), onAudioLevel: vi.fn(), onClose: vi.fn(), onUsage: vi.fn(),
    onTurnPhase: vi.fn(), onEndRequested: vi.fn(), onError: vi.fn(), onTranscript: vi.fn() }
  const promise = startOpenAiRealtime({
    model: 'gpt-realtime-2.1', voiceName: 'cedar', language: 'pt-BR', durationMinutes: 30,
    systemInstruction: 'Say hello.', reasoningMode: 'balanced', expressiveness: 'standard', signal, turnMode,
  }, cb)
  return { promise, cb }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.resetAllMocks()
  Socket.latest = undefined
})

it('starts only after the configured session is acknowledged and streams both directions', async () => {
  const { promise, cb } = start()
  await vi.waitFor(() => expect(Socket.latest).toBeDefined())
  const ws = Socket.latest!
  const capture = mocks.mic.start.mock.calls[0][1]
  expect(mocks.mic.start.mock.calls[0][0]).toBe(24000)
  ws.receive({ type: 'session.created' })
  capture(new Float32Array([0.1]), 0.02)
  expect(ws.events()).toHaveLength(1)
  expect(ws.events()[0].session).toMatchObject({ reasoning: { effort: 'low' }, audio: { output: { voice: 'cedar' } } })
  expect(cb.onOpen).not.toHaveBeenCalled()
  ws.receive({ type: 'session.updated' })
  ws.receive({ type: 'session.updated' })
  const session = await promise
  expect(cb.onOpen).toHaveBeenCalledOnce()
  expect(ws.events().filter(e => e.type === 'response.create')).toHaveLength(1)
  expect(ws.events()[0].session.audio.input.turn_detection).toMatchObject({ type: 'semantic_vad', eagerness: 'low', interrupt_response: false })
  ws.receive({ type: 'response.created', response: { id: 'r' } })
  ws.receive({ type: 'response.output_audio.delta', response_id: 'r', item_id: 'a', delta: 'AQI=' })
  expect(mocks.player.playPcm16).toHaveBeenCalledWith(new Uint8Array([1, 2]))
  mocks.player.remainingSeconds.mockReturnValue(0.1)
  ws.receive({ type: 'input_audio_buffer.speech_started' })
  capture(new Float32Array([0.9]), 0.02)
  expect(ws.events().map(e => e.type)).not.toContain('input_audio_buffer.append')
  expect(mocks.player.interrupt).not.toHaveBeenCalled()
  for (let n = 0; n < 45 && !mocks.player.interrupt.mock.calls.length; n++) {
    await new Promise(resolve => setTimeout(resolve, 3))
    capture(Float32Array.from({ length: 480 }, (_, i) => 0.04 * Math.sin((480 * n + i) * 0.05)), 0.02)
  }
  expect(mocks.player.interrupt).toHaveBeenCalledOnce()
  session.interruptInterviewer?.()
  expect(ws.events().filter(e => e.type === 'response.cancel')).toHaveLength(1)
  expect(ws.events().find(e => e.type === 'conversation.item.truncate')).toMatchObject({ type: 'conversation.item.truncate', item_id: 'a', audio_end_ms: 0 })
  ws.receive({ type: 'response.output_audio.delta', response_id: 'r', item_id: 'a', delta: 'AQI=' })
  expect(mocks.player.playPcm16).toHaveBeenCalledOnce()
  capture(new Float32Array([0.1]), 0.02)
  expect(ws.events().at(-1).type).toBe('input_audio_buffer.append')
  session.setPaused(true)
  capture(new Float32Array([0.1]), 0.02)
  session.setPaused(false)
  session.setMuted(true)
  capture(new Float32Array([0.1]), 0.02)
  expect(ws.events().filter(e => e.type === 'input_audio_buffer.append')).toHaveLength(2)
  expect(mocks.player.pause).toHaveBeenCalledOnce()
  ws.receive({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Teste' })
  expect(cb.onTranscript).toHaveBeenCalledWith('candidate', 'Teste')
  ws.receive({ type: 'response.function_call_arguments.done', name: 'end_interview' })
  expect(cb.onEndRequested).toHaveBeenCalledWith(0.1)
  session.stop()
  expect(mocks.mic.stop).toHaveBeenCalledOnce()
  expect(ws.close).toHaveBeenCalledOnce()
})

it('releases audio and reports an error when the websocket never confirms startup', async () => {
  vi.useFakeTimers()
  const { promise, cb } = start()
  const failure = expect(promise).rejects.toThrow('VOICE_CONNECT_TIMEOUT')
  await vi.advanceTimersByTimeAsync(30001)
  await failure
  expect(mocks.mic.stop).toHaveBeenCalledOnce()
  expect(mocks.player.close).toHaveBeenCalledOnce()
  expect(cb.onOpen).not.toHaveBeenCalled()
})

it('does not connect after cancellation while permission is pending', async () => {
  let release!: () => void
  mocks.mic.start.mockReturnValue(new Promise<void>(done => { release = done }))
  const controller = new AbortController()
  const { promise } = start(controller.signal)
  controller.abort()
  release()
  await expect(promise).rejects.toMatchObject({ name: 'AbortError' })
  expect(mocks.secret).not.toHaveBeenCalled()
})

it('closes the microphone when permission is denied and reports a specific error', async () => {
  mocks.mic.start.mockRejectedValue(new DOMException('', 'NotAllowedError'))
  const { promise } = start()
  await expect(promise).rejects.toThrow('VOICE_MIC_DENIED')
  expect(mocks.secret).not.toHaveBeenCalled()
  expect(mocks.player.close).toHaveBeenCalledOnce()
})

it('does not submit a manual answer on silence, playback or a second click', async () => {
  const { promise, cb } = start(undefined, 'manual')
  await vi.waitFor(() => expect(Socket.latest).toBeDefined())
  const ws = Socket.latest!
  ws.receive({ type: 'session.created' })
  expect(ws.events()[0].session.audio.input.turn_detection).toBeNull()
  ws.receive({ type: 'session.updated' })
  const session = await promise
  ws.receive({ type: 'response.created', response: { id: 'r' } })
  ws.receive({ type: 'response.output_audio.delta', response_id: 'r', item_id: 'a', delta: 'AQI=' })
  mocks.player.remainingSeconds.mockReturnValue(2)
  ws.receive({ type: 'response.done', response: { id: 'r', status: 'completed' } })
  const capture = mocks.mic.start.mock.calls[0][1]
  capture(new Float32Array([1]), 1)
  expect(session.submitAnswer?.()).toBe(false)
  expect(cb.onTurnPhase).toHaveBeenLastCalledWith('speaking')
  ;(mocks.player as typeof mocks.player & { onDrained(): void }).onDrained()
  expect(cb.onTurnPhase).toHaveBeenLastCalledWith('listening')
  capture(new Float32Array([0]), 3)
  expect(session.submitAnswer?.()).toBe(false)
  capture(new Float32Array([0.03]), 1)
  capture(new Float32Array([0]), 10)
  expect(ws.events().filter(e => e.type === 'input_audio_buffer.commit')).toHaveLength(0)
  expect(session.submitAnswer?.()).toBe(true)
  expect(session.submitAnswer?.()).toBe(false)
  expect(ws.events().slice(-2).map(e => e.type)).toEqual(['input_audio_buffer.commit', 'response.create'])
  session.stop()
})
