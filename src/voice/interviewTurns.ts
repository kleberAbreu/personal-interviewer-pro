import { SpeechInterrupt } from './speechInterrupt'
import type { Sensitivity, TurnMode } from '../types'

export type TurnPhase = 'waiting' | 'speaking' | 'listening'

export class InterviewTurns {
  phase: TurnPhase = 'waiting'
  private generationEnded = false
  private seconds = 0
  private hasSignal = false
  private gate?: SpeechInterrupt
  readonly mode: TurnMode
  private notify?: (phase: TurnPhase) => void
  constructor(mode: TurnMode, notify?: (phase: TurnPhase) => void, rate = 24000,
    sensitivity: Sensitivity = 'low', duck?: (quiet: boolean) => void, status?: (ready: boolean) => void) {
    if (mode === 'automatic') this.gate = new SpeechInterrupt(rate, sensitivity, duck ?? (() => {}), status ?? (() => {}))
    this.mode = mode
    this.notify = notify
  }

  private change(next: TurnPhase) {
    if (next === this.phase) return
    this.phase = next
    this.notify?.(next)
  }
  close() { this.gate?.close() }
  resetDetection() { this.gate?.reset() }
  microphone(frame: Float32Array, interrupt: () => void): Float32Array | null {
    if (this.phase === 'waiting') return null
    if (this.phase === 'speaking') {
      if (this.mode !== 'automatic') return null
      const speech = this.gate?.push(frame)
      if (!speech) return null
      interrupt()
      return (this.phase as TurnPhase) === 'listening' ? speech : null
    }
    const start = this.gate?.finish()
    if (!start) return frame
    const full = new Float32Array(start.length + frame.length)
    full.set(start)
    full.set(frame, start.length)
    return full
  }
  wait() {
    this.resetDetection()
    this.generationEnded = false
    this.seconds = 0
    this.hasSignal = false
    this.change('waiting')
  }
  playback() {
    this.generationEnded = false
    this.change('speaking')
  }
  end(remaining: number) {
    this.generationEnded = true
    if (remaining <= 0) this.drained()
  }
  drained() {
    if (this.generationEnded) this.change('listening')
  }
  takeFloor() {
    if (this.phase !== 'speaking') return false
    this.generationEnded = true
    this.change('listening')
    return true
  }
  record(samples: Float32Array, seconds: number) {
    if (this.mode !== 'manual') return
    this.seconds += seconds
    // Reject empty input without filtering soft speech out of the stream.
    this.hasSignal ||= samples.some(x => Math.abs(x) > 0.0005)
  }
  submit() {
    if (this.mode !== 'manual' || this.phase !== 'listening' || this.seconds < 0.12 || !this.hasSignal) return false
    this.wait()
    return true
  }
}
