import type { SettingsState } from '../store'
import type { CompanyBrief, InterviewConfig, InterviewPlan } from '../types'

const KEY = 'pip-interviews-v1'

// Explicit allowlist. Never persist credentials, transcripts or billing settings here.
export function interviewSettings(s: Pick<SettingsState, 'models' | 'interviewerTemplate' | 'extraInstructions' | 'candidateEngine' | 'candidateVoice' | 'candidateTtsModel'>) {
  const { models, interviewerTemplate, extraInstructions, candidateEngine, candidateVoice, candidateTtsModel } = s
  return { models, interviewerTemplate, extraInstructions, candidateEngine, candidateVoice, candidateTtsModel }
}

export type Snapshot = { config: InterviewConfig; settings: ReturnType<typeof interviewSettings> }
export type Preparation = { brief: CompanyBrief; plan: InterviewPlan }
export type Preset = Snapshot & { id: string; name: string; preparation?: Preparation }

export function sameSnapshot(a: Snapshot, b: Snapshot) {
  return JSON.stringify([a.config, a.settings]) === JSON.stringify([b.config, b.settings])
}

// Only inputs used by research and planning invalidate the saved roadmap.
export function samePlanningInputs(a: Snapshot, b: Snapshot) {
  const inputs = ({ config: c, settings: s }: Snapshot) => [
    c.area, c.customArea, c.interviewType, c.interviewLanguage, c.stressMode,
    c.duration, c.weights, c.jobDescription, c.cvText, s.models.researcher, s.models.planner,
  ]
  return JSON.stringify(inputs(a)) === JSON.stringify(inputs(b))
}

export function readPresets(): Preset[] {
  const entries = JSON.parse(localStorage.getItem(KEY) ?? '[]')
  if (!Array.isArray(entries) || !entries.every(p => p?.id && p.name && p.config?.weights && p.settings?.models?.interviewer)) {
    throw new Error('Invalid interview library')
  }
  return entries
}

export function writePreset(previous: Preset | undefined, next?: Preset) {
  const entries = readPresets()
  const current = entries.find(p => p.id === previous?.id)
  if (JSON.stringify(current) !== JSON.stringify(previous)) throw new Error('Interview changed in another tab')
  const remaining = entries.filter(p => p.id !== previous?.id)
  if (next) {
    if (remaining.some(p => p.name.toLowerCase() === next.name.toLowerCase())) throw new Error('duplicate')
    remaining.unshift(next)
  }
  localStorage.setItem(KEY, JSON.stringify(remaining))
  return remaining
}
