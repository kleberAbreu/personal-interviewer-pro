import { describe, expect, it } from 'vitest'
import { buildInterviewerPrompt, DEFAULT_INTERVIEWER_TEMPLATES, plannerPrompt } from './prompts'

describe.each(['pt-BR', 'en-US'] as const)('interview pacing in %s', language => {
  it('plans independently answerable questions in separate entries and turns', () => {
    const prompt = plannerPrompt(language)
    expect(prompt).toContain('split it into separate entries with distinct question IDs')
    expect(prompt).toContain('a candidate answer in between')
  })

  it.each(['default', 'saved'] as const)('applies the rule with a %s template and a compound saved question', kind => {
    const rule = language === 'pt-BR' ? 'Faça uma pergunta por vez' : 'Ask one question at a time'
    const question = 'What was your decision and how did your team react?'
    const extra = 'Cover leadership and results'
    const prompt = buildInterviewerPrompt({
      template: kind === 'default' ? DEFAULT_INTERVIEWER_TEMPLATES[language] : 'Custom: {{PLAN}}',
      language, companyBrief: {}, styleProfile: {}, plan: [{ primary_question: question }],
      durationMinutes: 30, stressMode: true, extraInstructions: extra,
    })
    expect(prompt).toContain(question)
    expect(prompt).toContain(extra)
    expect(prompt.indexOf(rule)).toBeGreaterThan(prompt.indexOf(extra))
    expect(prompt).toContain(language === 'pt-BR' ? 'espere a resposta' : "wait for the candidate's answer")
  })
})
