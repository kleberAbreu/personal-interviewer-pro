import { afterEach, expect, it, vi } from 'vitest'
import type { LiveConnectParameters } from '@google/genai/web'
import { startGeminiLive } from './geminiLive'

const m = vi.hoisted(() => ({
  connect: vi.fn(), start: vi.fn(), remaining: vi.fn(), interrupt: vi.fn(), play: vi.fn(),
  send: vi.fn(), text: vi.fn(),
}))
vi.mock('@google/genai/web', async importOriginal => ({
  ...await importOriginal<typeof import('@google/genai/web')>(),
  GoogleGenAI: class { live = { connect: m.connect } },
}))
vi.mock('./broker', () => ({ requestGeminiToken: async () => ({ token: 'test', expiresAt: new Date(Date.now() + 60000).toISOString() }) }))
vi.mock('./silero', () => ({ loadSilero: async () => () => async () => 0.99 }))
vi.mock('./audio', async importOriginal => ({
  ...await importOriginal<typeof import('./audio')>(),
  MicCapture: class { start = m.start; stop() {} },
  PcmPlayer: class { duck() {} remainingSeconds = m.remaining; interrupt = m.interrupt; playPcm16 = m.play; close() {} },
}))
afterEach(() => vi.resetAllMocks())

it.each(['manual', 'automatic'] as const)('controls Gemini microphone frames and turn boundaries in %s mode', async turnMode => {
  m.remaining.mockReturnValue(0)
  m.start.mockResolvedValue(undefined)
  m.connect.mockResolvedValue({ sendRealtimeInput: m.send, sendClientContent: m.text, close() {} })
  const onTurnPhase = vi.fn()
  const session = await startGeminiLive({
    model: 'gemini-4-live', voiceName: 'Kore', language: 'pt-BR', durationMinutes: 30,
    systemInstruction: 'Test', reasoningMode: 'fast', expressiveness: 'standard', turnMode,
  }, { onOpen: vi.fn(), onUsage: vi.fn(), onClose: vi.fn(), onError: vi.fn(), onEndRequested: vi.fn(), onAudioLevel: vi.fn(), onTranscript: vi.fn(), onTurnPhase })
  try {
    const { config, callbacks } = m.connect.mock.calls[0][0] as LiveConnectParameters
    expect(config?.realtimeInputConfig?.automaticActivityDetection).toMatchObject(
      turnMode === 'manual' ? { disabled: true } : { silenceDurationMs: 1600 })
    callbacks.onopen?.()
    await Promise.resolve()
    const capture = m.start.mock.calls[0][1]
    const chunk = { serverContent: { modelTurn: { parts: [{ inlineData: { data: 'AQI=' } }] } } }
    callbacks.onmessage(chunk)
    capture(new Float32Array([0.2]), 0.5)
    expect(onTurnPhase).toHaveBeenLastCalledWith('speaking')
    expect(m.send.mock.calls.filter(([x]) => x.audio)).toHaveLength(0)
    if (turnMode === 'manual') session.interruptInterviewer?.()
    else for (let n = 0; n < 45 && !m.interrupt.mock.calls.length; n++) {
      await new Promise(resolve => setTimeout(resolve, 3))
      capture(Float32Array.from({ length: 320 }, (_, i) => 0.04 * Math.sin((320 * n + i) * 0.07)), 0.02)
    }
    callbacks.onmessage(chunk)
    expect(m.play).toHaveBeenCalledOnce()
    expect(onTurnPhase).toHaveBeenLastCalledWith('listening')
    capture(new Float32Array([0.2]), 0.5)
    capture(new Float32Array([0]), 7)
    expect(m.send.mock.calls.filter(([x]) => x.audio)).toHaveLength(turnMode === 'manual' ? 2 : 3)
    expect(m.send.mock.calls.filter(([x]) => x.activityEnd)).toHaveLength(0)
    expect(session.submitAnswer?.()).toBe(turnMode === 'manual')
    expect(session.submitAnswer?.()).toBe(false)
    expect(m.send.mock.calls.filter(([x]) => x.activityEnd)).toHaveLength(turnMode === 'manual' ? 1 : 0)
  } finally { session.stop() }
})

it('flushes interleaved turns in order and includes the final unfinished answer once', async () => {
  const close = vi.fn()
  m.connect.mockResolvedValue({ close })
  const onTranscript = vi.fn()
  const onError = vi.fn()
  const session = await startGeminiLive({
    model: 'gemini-4-live', voiceName: 'Kore', language: 'pt-BR', durationMinutes: 30,
    systemInstruction: 'Test', reasoningMode: 'fast', expressiveness: 'standard', captureMic: false,
  }, { onOpen: vi.fn(), onUsage: vi.fn(), onClose: vi.fn(), onError, onEndRequested: vi.fn(), onAudioLevel: vi.fn(), onTranscript })
  const { callbacks } = m.connect.mock.calls[0][0] as LiveConnectParameters
  callbacks.onmessage({ serverContent: { inputTranscription: { text: 'A minha ' } } })
  callbacks.onmessage({ serverContent: { inputTranscription: { text: 'resposta.' }, outputTranscription: { text: 'E depois?' }, turnComplete: true } })
  callbacks.onmessage({ serverContent: { inputTranscription: { text: 'Medi o resultado.' } } })
  session.stop()
  session.stop()
  callbacks.onmessage({ serverContent: { inputTranscription: { text: 'late' }, turnComplete: true } })
  expect(onTranscript.mock.calls).toEqual([
    ['candidate', 'A minha resposta.'], ['interviewer', 'E depois?'], ['candidate', 'Medi o resultado.'],
  ])
  expect(close).toHaveBeenCalledOnce()
  expect(onError).not.toHaveBeenCalled()
})

it('closes late connections without greeting or opening the mic after cancellation', async () => {
  const attempt = new AbortController()
  const close = vi.fn()
  const pending = Promise.withResolvers<{ close: typeof close }>()
  m.connect.mockReturnValue(pending.promise)
  const onOpen = vi.fn()
  const session = startGeminiLive({
    model: 'gemini-4-live', voiceName: 'Kore', language: 'pt-BR', durationMinutes: 30, signal: attempt.signal,
    systemInstruction: 'Test', reasoningMode: 'fast', expressiveness: 'standard', turnMode: 'manual',
  }, { onOpen, onUsage: vi.fn(), onClose: vi.fn(), onError: vi.fn(), onEndRequested: vi.fn(), onAudioLevel: vi.fn(), onTranscript: vi.fn() })
  await vi.waitFor(() => expect(m.connect).toHaveBeenCalled())
  attempt.abort()
  m.connect.mock.calls[0][0].callbacks.onopen()
  pending.resolve({ close })
  await expect(session).rejects.toMatchObject({ name: 'AbortError' })
  expect(close).toHaveBeenCalledOnce()
  expect(onOpen).not.toHaveBeenCalled()
  expect(m.start).not.toHaveBeenCalled()
})
