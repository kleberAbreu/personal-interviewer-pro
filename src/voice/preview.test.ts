import { afterEach, expect, it, vi } from 'vitest'
import { previewVoice, type PreviewOptions } from './preview'
import { getVoiceBrokerStatus, requestOpenAiClientSecret } from './broker'
import { startVoiceSession } from './index'

vi.mock('./broker', () => ({ getVoiceBrokerStatus: vi.fn(), requestOpenAiClientSecret: vi.fn() }))
vi.mock('./index', () => ({ startVoiceSession: vi.fn() }))

vi.mock('./audio', () => ({
  PcmPlayer: class {
    resume = vi.fn()
    close = vi.fn()
    playPcm16 = vi.fn()
    remainingSeconds = () => 1
  },
  b64Decode: vi.fn(),
}))

const options: PreviewOptions = {
  model: { provider: 'openai', model: 'gpt-realtime-2.1' }, voice: 'cedar',
  language: 'pt-BR', reasoning: 'fast', expressiveness: 'standard',
}
function setup() {
  const session = { stop: vi.fn(), sendText: vi.fn(), sendAudio: vi.fn(), setMuted: vi.fn(), setPaused: vi.fn() }
  vi.mocked(getVoiceBrokerStatus).mockResolvedValue({ openai: true, gemini: true })
  vi.mocked(startVoiceSession).mockResolvedValue(session)
  return session
}
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

it('requests one Portuguese OpenAI sample and closes playback on cancellation', async () => {
  setup()
  const send = vi.fn()
  const close = vi.fn()
  let socket!: WebSocket
  vi.stubGlobal('WebSocket', class {
    constructor() { socket = this as unknown as WebSocket }
    send = send
    close = close
  })
  vi.mocked(requestOpenAiClientSecret).mockResolvedValue({ value: 'temporary', expiresAt: 123 })
  const notify = vi.fn()
  const stop = previewVoice(options, notify)
  await vi.waitFor(() => expect(socket).toBeDefined())
  expect(requestOpenAiClientSecret).toHaveBeenCalledWith(options.model.model, 'cedar')
  socket.onopen?.(new Event('open'))
  expect(JSON.parse(send.mock.calls[0][0]).response.instructions).toContain('Olá!')
  socket.onmessage?.(new MessageEvent('message', { data: '{"type":"response.output_audio.delta","delta":"AAA="}' }))
  expect(notify).toHaveBeenLastCalledWith('playing')
  stop()
  socket.onerror?.(new Event('error'))
  expect(close).toHaveBeenCalledOnce()
  expect(notify).toHaveBeenLastCalledWith('idle')
})

it('plays English Gemini audio until the queue drains', async () => {
  const session = setup()
  const notify = vi.fn()
  previewVoice({ ...options, model: { provider: 'gemini', model: 'gemini-4-live' }, voice: 'Kore', language: 'en-US' }, notify)
  await vi.waitFor(() => expect(session.sendText).toHaveBeenCalledWith(expect.stringContaining('Hello!')))
  const [, opts, cb] = vi.mocked(startVoiceSession).mock.calls[0]
  expect(opts).toMatchObject({ voiceName: 'Kore', captureMic: false, kickoff: false })
  vi.useFakeTimers()
  cb.onPlaybackStart?.()
  cb.onPlaybackEnd?.(2)
  vi.advanceTimersByTime(1900)
  expect(session.stop).not.toHaveBeenCalled()
  vi.advanceTimersByTime(500)
  expect(session.stop).toHaveBeenCalledOnce()
  expect(notify).toHaveBeenLastCalledWith('idle')
})

it('requires the selected provider key', async () => {
  vi.mocked(getVoiceBrokerStatus).mockResolvedValue({ openai: false, gemini: true })
  const notify = vi.fn()
  previewVoice(options, notify)
  await vi.waitFor(() => expect(notify).toHaveBeenLastCalledWith('missing-key'))
  expect(requestOpenAiClientSecret).not.toHaveBeenCalled()
  expect(startVoiceSession).not.toHaveBeenCalled()
})

it('closes a connection that finishes opening after cancellation', async () => {
  const session = setup()
  let resolve!: (value: typeof session) => void
  vi.mocked(startVoiceSession).mockReturnValue(new Promise<typeof session>(done => { resolve = done }))
  const stop = previewVoice({ ...options, model: { provider: 'gemini', model: 'gemini-4-live' } }, vi.fn())
  await vi.waitFor(() => expect(startVoiceSession).toHaveBeenCalledOnce())
  stop()
  resolve(session)
  await vi.waitFor(() => expect(session.stop).toHaveBeenCalledOnce())
})
