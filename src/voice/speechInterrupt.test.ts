import { expect, it, vi } from 'vitest'
import { SpeechInterrupt } from './speechInterrupt'

vi.mock('./silero', () => ({ loadSilero: async () => () => async (frame: Float32Array) => frame[0] }))
const frame = (p: number) => new Float32Array(512).fill(p)
async function setup(level: 'low' | 'medium' | 'high') {
  const duck = vi.fn(), ready = vi.fn()
  const gate = new SpeechInterrupt(16000, level, duck, ready)
  await vi.waitFor(() => expect(ready).toHaveBeenCalledWith(true))
  async function feed(p: number, count: number) {
    for (let i = 0; i < count; i++) expect(gate.push(frame(p))).toBeNull()
    await new Promise(resolve => setTimeout(resolve, 0))
  }
  return { gate, duck, feed }
}
it.each([['low', 19], ['medium', 14], ['high', 9]] as const)('confirms %s only after sustained speech and preserves onset', async (level, count) => {
  const { gate, duck, feed } = await setup(level)
  await feed(0, 15)
  await feed(1, count - 1)
  expect(duck.mock.calls).toEqual([[true]])
  await feed(1, 1)
  const audio = gate.push(frame(1))!
  expect(audio.indexOf(1)).toBe(5 * 512)
  expect(audio.length).toBe((count + 6) * 512)
  expect(duck.mock.calls).toEqual([[true], [false]])
})
it('restores volume after short sounds and ignores stale predictions on reset', async () => {
  const { gate, duck, feed } = await setup('low')
  await feed(1, 6)
  await feed(0, 5)
  expect(duck.mock.calls).toEqual([[true], [false]])
  for (let i = 0; i < 20; i++) gate.push(frame(1))
  gate.reset()
  await feed(0.7, 20)
  expect(gate.finish()).toBeNull()
  expect(duck).toHaveBeenCalledTimes(2)
})
it('keeps speech overlapping the natural end of playback and clears attenuation', async () => {
  const { gate, duck, feed } = await setup('low')
  await feed(1, 7)
  expect(gate.finish()?.length).toBe(7 * 512)
  expect(duck).toHaveBeenLastCalledWith(false)
  expect(gate.finish()).toBeNull()
})
