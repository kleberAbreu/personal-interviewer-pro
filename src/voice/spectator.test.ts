import { afterEach, expect, it, vi } from 'vitest'
import { startDualLiveSession } from './dualLive'
import { startSpectatorSession, type SpectatorOptions } from './spectator'
import type { VoiceCallbacks } from './types'

const m = vi.hoisted(() => ({
  live: vi.fn(), gemini: vi.fn(), turn: vi.fn(), speak: vi.fn(), close: vi.fn(),
}))
vi.mock('./index', () => ({ startVoiceSession: m.live }))
vi.mock('./geminiLive', () => ({ startGeminiLive: m.gemini }))
vi.mock('../agents/candidate', () => ({ runCandidateTurn: m.turn }))
vi.mock('./tts', () => ({
  TtsSpeaker: class { speak = m.speak; close = m.close; pause() {} resume() {} },
}))

function setup() {
  const controller = new AbortController()
  const opts = {
    config: { interviewLanguage: 'pt-BR', area: 'Software', cvText: 'Example', jobDescription: 'Example' },
    interviewerRef: { provider: 'gemini', model: 'gemini-4-live' },
    candidateRef: { provider: 'openai', model: 'gpt-6.2-sol' },
    keys: { openrouter: '' }, signal: controller.signal, systemInstruction: 'Test',
    ttsModel: 'test', candidateVoice: 'Kore',
  } as SpectatorOptions
  const cb = { onPhase: vi.fn(), onTranscript: vi.fn(), onCandidateCost: vi.fn(), onUsage: vi.fn(),
    onError: vi.fn(), onEndRequested: vi.fn(), onClose: vi.fn() }
  const voice = { setPaused: vi.fn(), stop: vi.fn(), sendText: vi.fn() }
  m.live.mockResolvedValue(voice)
  m.turn.mockResolvedValue({ data: 'Answer', costUsd: 0.1 })
  m.speak.mockResolvedValue(2)
  return { controller, opts, cb, voice }
}

afterEach(() => vi.resetAllMocks())

it('closes the candidate when the interviewer cannot connect in dual-live mode', async () => {
  const { opts, cb, voice } = setup()
  m.gemini.mockResolvedValueOnce(voice).mockRejectedValueOnce(new Error('offline'))
  await expect(startDualLiveSession(opts, cb)).rejects.toThrow('offline')
  expect(voice.stop).toHaveBeenCalledOnce()
})

it('suspends both directions of the dual-live relay and drains queued audio only once', async () => {
  const { opts, cb, voice } = setup()
  const candidate = { ...voice, sendAudio: vi.fn() }
  const interviewer = { ...voice, sendAudio: vi.fn() }
  m.gemini.mockResolvedValueOnce(candidate).mockResolvedValueOnce(interviewer)
  const session = await startDualLiveSession(opts, cb)
  session.setPaused(true)
  for (const [, callbacks] of m.gemini.mock.calls) callbacks.onAudioChunk(new Uint8Array(480))
  expect(interviewer.sendAudio).not.toHaveBeenCalled()
  expect(candidate.sendAudio).not.toHaveBeenCalled()
  session.setPaused(false)
  session.setPaused(false)
  expect(interviewer.sendAudio).toHaveBeenCalledOnce()
  expect(candidate.sendAudio).toHaveBeenCalledOnce()
  session.setPaused(true)
  m.gemini.mock.calls[1][1].onAudioChunk(new Uint8Array(480))
  session.stop()
  session.setPaused(false)
  expect(candidate.sendAudio).toHaveBeenCalledOnce()
})

it('releases the speech player on startup failure', async () => {
  const { opts, cb } = setup()
  m.live.mockRejectedValue(new Error('offline'))
  await expect(startSpectatorSession(opts, cb)).rejects.toThrow('offline')
  expect(m.close).toHaveBeenCalledOnce()
})

it('cancels the pending voice connection and stops a session returned after cancellation', async () => {
  const { opts, cb, voice, controller } = setup()
  const pending = Promise.withResolvers<typeof voice>()
  m.live.mockReturnValue(pending.promise)
  const session = startSpectatorSession(opts, cb)
  controller.abort()
  expect(m.live.mock.calls[0][1].signal.aborted).toBe(true)
  pending.resolve(voice)
  await expect(session).rejects.toMatchObject({ name: 'AbortError' })
  expect(voice.stop).toHaveBeenCalledOnce()
  expect(m.close).toHaveBeenCalledOnce()
})

it('defers a candidate turn while paused and sends it just once on resume', async () => {
  const { opts, cb, voice } = setup()
  const session = await startSpectatorSession(opts, cb)
  const events: VoiceCallbacks = m.live.mock.calls[0][2]
  session.setPaused(true)
  events.onTranscript('interviewer', 'Question?')
  events.onTurnComplete?.()
  events.onTurnComplete?.()
  await Promise.resolve()
  expect(m.turn).not.toHaveBeenCalled()
  session.setPaused(false)
  await vi.waitFor(() => expect(voice.sendText).toHaveBeenCalledWith('Answer'))
  expect(m.turn).toHaveBeenCalledOnce()
  expect(m.speak).toHaveBeenCalledOnce()
  expect(session.getTranscript().map(e => e.text)).toEqual(['Question?', 'Answer'])
  session.stop()
})

it('does not play, record or count a late candidate response after finish', async () => {
  const { opts, cb, voice } = setup()
  const pending = Promise.withResolvers<{ data: string; costUsd: number }>()
  m.turn.mockReturnValue(pending.promise)
  const session = await startSpectatorSession(opts, cb)
  const events: VoiceCallbacks = m.live.mock.calls[0][2]
  events.onTranscript('interviewer', 'Question?')
  events.onTurnComplete?.()
  await vi.waitFor(() => expect(m.turn).toHaveBeenCalled())
  session.stop()
  expect(m.turn.mock.calls[0][4].aborted).toBe(true)
  pending.resolve({ data: 'Late answer', costUsd: 1 })
  await pending.promise
  expect(m.speak).not.toHaveBeenCalled()
  expect(voice.sendText).not.toHaveBeenCalled()
  expect(cb.onCandidateCost).not.toHaveBeenCalled()
  expect(cb.onTranscript).toHaveBeenCalledOnce()
  expect(cb.onError).not.toHaveBeenCalled()
})
