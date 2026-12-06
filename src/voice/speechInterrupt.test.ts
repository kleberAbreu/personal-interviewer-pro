import { expect, it } from 'vitest'
import { SpeechInterrupt } from './speechInterrupt'

it.each([16000,24000])('preserves sustained speech with small microphone frames at %i Hz', rate => {
  const gate = new SpeechInterrupt(rate)
  const size = rate / 100
  for (let n = 0; n < 40; n++) {
    const samples = Float32Array.from({ length: size }, (_, i) => 0.045 * Math.sin(2 * Math.PI * 165 * (i + n * size) / rate))
    const audio = gate.push(samples)
    if (audio) {
      expect(n).toBeGreaterThanOrEqual(27)
      expect(audio.length).toBe((n + 1) * size)
      return
    }
  }
  throw Error('No interruption')
})

it('rejects a short voiced burst, sustained broadband noise and silence', () => {
  const gate = new SpeechInterrupt(16000)
  let seed = 42
  for (let n = 0; n < 150; n++) {
    const audio = Float32Array.from({ length: 320 }, (_, i) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return n < 7 ? 0.5 * Math.sin(i * 0.07) : n < 90 ? (seed / 2**32 - 0.5) * 0.12 : 0
    })
    expect(gate.push(audio)).toBeNull()
  }
})
