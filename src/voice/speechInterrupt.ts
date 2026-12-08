import type { Sensitivity } from '../types'
import { downsample } from './audio'

// Silero v5 scores 512 samples at 16 kHz (32 ms). A few weak frames between
// syllables are fine, but a long gap must never join two unrelated noises.
const profiles = {
  low:    { threshold: 0.82, frames: 19 },
  medium: { threshold: 0.70, frames: 14 },
  high:   { threshold: 0.58, frames: 9 },
}
type Predictor = (frame: Float32Array) => Promise<number>
export class SpeechInterrupt {
  private rate: number
  private profile: typeof profiles.low
  private duck: (quiet: boolean) => void
  private status: (ready: boolean) => void
  private factory?: () => Predictor
  private predict?: Predictor
  private epoch = 0
  private pending = 0
  private queue = Promise.resolve()
  private frames: Float32Array[] = []
  private length = 0
  private partial = new Float32Array(0)
  private received = 0
  private processed = 0
  private onset = 0
  private hits = 0
  private gap = 0
  private quiet = false
  private confirmed = false
  private closed = false

  constructor(rate: number, sensitivity: Sensitivity, duck: (quiet: boolean) => void, status: (ready: boolean) => void) {
    this.rate = rate
    this.profile = profiles[sensitivity] ?? profiles.low
    this.duck = duck
    this.status = status
    void import('./silero').then(m => m.loadSilero()).then(factory => {
      if (this.closed) return
      this.factory = factory
      this.status(true)
    }).catch(() => this.fail())
  }
  private fail() {
    if (this.closed) return
    this.factory = undefined
    this.reset()
    this.status(false)
  }
  private volume(quiet: boolean) {
    if (this.quiet === quiet) return
    this.quiet = quiet
    this.duck(quiet)
  }
  reset() {
    this.epoch++
    this.predict = undefined
    this.frames = []
    this.partial = new Float32Array(0)
    this.received = this.processed = this.onset = this.length = this.hits = this.gap = this.pending = 0
    this.confirmed = false
    this.volume(false)
  }
  close() { this.closed = true; this.reset() }

  private score(probability: number) {
    if (this.confirmed) return
    this.processed += this.rate * 0.032
    if (probability >= this.profile.threshold) {
      if (!this.hits) this.onset = this.processed - this.rate * 0.192
      this.gap = 0
      this.hits++
      if (this.hits >= 3) this.volume(true)
      if (this.hits >= this.profile.frames) this.confirmed = true
    } else {
      this.gap++
      if (this.gap >= 2) this.hits = Math.max(0, this.hits - 1)
      if (this.gap >= 5) this.hits = 0
      if (!this.hits) this.volume(false)
    }
  }
  push(audio: Float32Array): Float32Array | null {
    if (this.closed || !this.factory) return null
    this.frames.push(audio)
    this.received += audio.length
    this.length += audio.length
    while (this.length > this.rate * 1.6 && this.frames.length) this.length -= this.frames.shift()!.length
    if (this.confirmed) return this.flush()
    const block = this.rate * 0.032
    const merged = new Float32Array(this.partial.length + audio.length)
    merged.set(this.partial)
    merged.set(audio, this.partial.length)
    let offset = 0
    const epoch = this.epoch
    const predict = this.predict ??= this.factory()
    while (offset + block <= merged.length) {
      const part = merged.slice(offset, offset + block)
      const frame = this.rate === 16000 ? part : downsample(part, this.rate, 16000)
      offset += block
      if (++this.pending > 24) { this.fail(); return null }
      this.queue = this.queue.then(async () => {
        if (epoch !== this.epoch) return
        const p = await predict(frame)
        if (epoch !== this.epoch) return
        this.pending--
        this.score(p)
      }).catch(() => { if (epoch === this.epoch) this.fail() })
    }
    this.partial = merged.slice(offset)
    return null
  }
  finish(): Float32Array | null {
    if (!this.frames.length) return null
    // Preserve overlapping speech when playback ends naturally, without
    // cancelling the question or replaying earlier background noise.
    if (this.confirmed || (this.hits >= 5 && this.gap < 2)) return this.flush()
    this.reset()
    return null
  }
  private flush() {
    const result = new Float32Array(this.length)
    let at = 0
    for (const audio of this.frames) { result.set(audio, at); at += audio.length }
    const start = Math.max(0, this.length - (this.received - this.onset))
    this.reset()
    return result.subarray(Math.round(start))
  }
}
