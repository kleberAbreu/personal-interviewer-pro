import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildInterviewerPrompt } from '../config/prompts'
import { useSettings } from '../store'
import { interviewSettings, readPresets, samePlanningInputs, sameSnapshot, writePreset } from './presets'
import type { Preset } from './presets'

const preset: Preset = {
  id: 'a', name: 'Leadership',
  config: {
    area: 'Produto', interviewType: 'Mista', interviewLanguage: 'pt-BR', feedbackLanguage: 'en-US',
    stressMode: true, candidateMode: 'human', voiceName: 'marin', voiceReasoningMode: 'balanced',
    voiceExpressiveness: 'standard', duration: 30, jobDescription: 'Manager', cvText: 'Résumé',
    weights: { communication: 20, technical: 30, cultureFit: 15, structure: 15, depth: 20 },
  },
  settings: interviewSettings({ ...useSettings.getState(), extraInstructions: 'Ask about hiring' }),
}

describe('saved interviews', () => {
  beforeEach(() => {
    let value: string | null = null
    vi.stubGlobal('localStorage', { getItem: () => value, setItem: (_: string, data: string) => { value = data } })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('round-trips prompts, models and form fields without credentials or account preferences', () => {
    writePreset(undefined, preset)
    expect(readPresets()).toEqual([preset])
    expect(readPresets()[0].settings).not.toHaveProperty('keys')
    expect(readPresets()[0].settings).not.toHaveProperty('usdToBrl')
  })

  it('persists interruption sensitivity without requiring a new plan', () => {
    const tuned: Preset = { ...preset, config: { ...preset.config, sensitivity: 'medium' } }
    writePreset(undefined, tuned)
    expect(readPresets()[0].config.sensitivity).toBe('medium')
    expect(samePlanningInputs(preset, tuned)).toBe(true)
    expect(sameSnapshot(preset, tuned)).toBe(false)
  })

  it('saves the manual answer mode without invalidating a prepared interview', () => {
    const manual: Preset = { ...preset, config: { ...preset.config, turnMode: 'manual' } }
    writePreset(undefined, manual)
    expect(readPresets()[0].config.turnMode).toBe('manual')
    expect(samePlanningInputs(preset, manual)).toBe(true)
    expect(sameSnapshot(preset, manual)).toBe(false)
  })

  it('copies, renames and removes independently and rejects stale edits or duplicate names', () => {
    writePreset(undefined, preset)
    const copy = { ...preset, id: 'b', name: 'Second' }
    writePreset(undefined, copy)
    expect(() => writePreset(copy, { ...copy, name: 'LEADERSHIP' })).toThrow('duplicate')
    const renamed = { ...copy, name: 'Third' }
    writePreset(copy, renamed)
    expect(() => writePreset(copy)).toThrow('another tab')
    expect(writePreset(renamed)).toEqual([preset])
  })

  it('retains the plan for prompt changes but invalidates it for planning inputs', () => {
    const edited = { ...preset, settings: { ...preset.settings, extraInstructions: 'Ask for examples' } }
    expect(sameSnapshot(preset, edited)).toBe(false)
    expect(samePlanningInputs(preset, edited)).toBe(true)
    expect(samePlanningInputs(preset, { ...preset, config: { ...preset.config, duration: 45 } })).toBe(false)
  })

  it('includes literal custom instructions even when the template omits EXTRA', () => {
    const prompt = buildInterviewerPrompt({ template: 'Practice {{PLAN}}', language: 'en-US', durationMinutes: 30,
      companyBrief: {}, styleProfile: {}, plan: { topic: 'Hiring' }, stressMode: false, extraInstructions: 'Ask about $&' })
    expect(prompt).toContain('Hiring')
    expect(prompt).toContain('Ask about $&')
  })
})
