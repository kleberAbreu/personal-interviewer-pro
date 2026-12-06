import type { TurnMode } from '../types'

export type TurnPhase = 'waiting' | 'speaking' | 'listening'

// Human interviews only. Both the provider and the browser playback queue must
// finish the question before microphone frames can enter the candidate's turn.
export class InterviewTurns {
  phase: TurnPhase = 'waiting'
  private generationEnded = false
  private seconds = 0
  private hasSignal = false
  readonly mode: TurnMode
  private notify?: (phase: TurnPhase) => void
  constructor(mode: TurnMode, notify?: (phase: TurnPhase) => void) {
    this.mode = mode
    this.notify = notify
  }

  private change(next: TurnPhase) {
    if (next === this.phase) return
    this.phase = next
    this.notify?.(next)
  }
  wait() {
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
