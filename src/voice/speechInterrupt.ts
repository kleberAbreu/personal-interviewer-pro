// A short rolling window for intentional barge-in during interviewer playback.
// Use periodicity as a cue for voiced sounds; volume alone also fires on coughs.
function isVoiced(frame: Float32Array, rate: number) {
  if (frame.length < rate * 0.016) return false
  const stride = Math.max(1, Math.floor(rate / 6000))
  const n = Math.floor(frame.length / stride)
  let mean = 0
  for (let i = 0; i < n; i++) mean += frame[i * stride] / n
  let energy = 0
  for (let i = 0; i < n; i++) energy += (frame[i * stride] - mean) ** 2
  if (energy / n < 0.009 ** 2) return false
  const hz = rate / stride
  for (let lag = Math.ceil(hz / 430); lag <= Math.min(n / 2, hz / 75); lag++) {
    let cross = 0, a2 = 0, b2 = 0
    for (let i = lag; i < n; i++) {
      const a = frame[i * stride] - mean, b = frame[(i - lag) * stride] - mean
      cross += a * b
      a2 += a * a
      b2 += b * b
    }
    if (cross > 0 && cross * cross > 0.57 ** 2 * a2 * b2) return true
  }
  return false
}

export class SpeechInterrupt {
  private frames: { audio: Float32Array; voiced: boolean }[] = []
  private context = new Float32Array(0)
  private length = 0
  private voiced = 0
  private rate: number
  constructor(rate: number) { this.rate = rate }
  reset() { this.frames = []; this.context = new Float32Array(0); this.length = this.voiced = 0 }

  push(audio: Float32Array): Float32Array | null {
    // Microphone callback sizes depend on the native device sample rate.
    const analysis = new Float32Array(this.context.length + audio.length)
    analysis.set(this.context)
    analysis.set(audio, this.context.length)
    this.context = analysis.slice(-Math.round(this.rate * 0.032))
    const voiced = isVoiced(this.context, this.rate)
    this.frames.push({ audio, voiced })
    this.length += audio.length
    if (voiced) this.voiced += audio.length
    while (this.frames.length && this.length > this.rate * 0.55) {
      const first = this.frames.shift()!
      this.length -= first.audio.length
      if (first.voiced) this.voiced -= first.audio.length
    }
    if (!voiced || this.voiced < this.rate * 0.28) return null
    return this.flush()
  }
  // If speech began just before playback naturally ended, preserve its onset.
  finish(): Float32Array | null {
    if (!this.frames.length) return null
    if (this.voiced > 0 && this.frames.slice(-3).some(f => f.voiced)) return this.flush()
    this.reset()
    return null
  }
  private flush() {
    const result = new Float32Array(this.length)
    let at = 0
    for (const { audio } of this.frames) { result.set(audio, at); at += audio.length }
    this.reset()
    return result
  }
}
