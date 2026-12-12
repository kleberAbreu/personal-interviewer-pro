import { expect, it } from 'vitest'
import { parseReport, validateBrief, validatePlan } from './agentOutput'
import { extractJson } from './json'
import type { CompanyBrief, InterviewPlan } from '../types'

const report = {
  meta: { role_title: 'Engineer', seniority_expected: { level: 'Senior' }, evidence_status: 'sufficient' },
  executive_summary: {
    overall_weighted_score_1_to_5: 4.12345, summary_text: 'Good',
    top_strengths: [{ title: 'Scope', why_it_matters: 'Impact', evidence_quote: 'We saved 12.345678%.' }],
    top_gaps: [],
  },
  competency_breakdown: [{ competency: 'Planning', score_1_to_5: 4, what_went_well: [], what_to_improve: ['Time'] }],
  key_moments: [],
  question_level_feedback: [{ question_summary: 'Decision?', issues_detected: [], example_improved_answer: 'I measured' }],
  two_week_training_plan: { weekly_goals: [{ week: 1, goals: ['Practice'] }] },
}

it('keeps all digits in literal evidence and scores, including fenced and wrapped responses', () => {
  const raw = JSON.stringify(report)
  expect(parseReport('Here is the result: ' + raw)).toEqual(report)
  expect(parseReport('```json\n' + JSON.stringify({ report_data: report }) + '\n```')).toEqual(report)
})

it('rejects a truncated JSON object instead of inventing missing fields', () => {
  expect(() => extractJson('{"value":{"message":"incomplete"}')).toThrow('MODEL_JSON_NOT_FOUND')
})

it.each([
  { meta: { ...report.meta, role_title: {} } },
  { meta: { ...report.meta, evidence_status: 'unknown' } },
  { meta: { ...report.meta, evidence_status: 'insufficient' } },
  { executive_summary: { ...report.executive_summary, overall_weighted_score_1_to_5: 5.0001 } },
  { executive_summary: { ...report.executive_summary, top_strengths: [null] } },
  { executive_summary: { ...report.executive_summary, top_gaps: [{ title: 'Example', impact: {} }] } },
  { competency_breakdown: [{ ...report.competency_breakdown[0], what_to_improve: [{}] }] },
  { key_moments: [null] },
  { question_level_feedback: [{ ...report.question_level_feedback[0], issues_detected: [{}] }] },
  { two_week_training_plan: { weekly_goals: [{ week: 1, goals: [{}] }] } },
])('keeps malformed reports off the results screen (%#)', partial => {
  expect(() => parseReport(JSON.stringify({ ...report, ...partial }))).toThrow('REPORT_INVALID')
})

it('rejects invalid ready screen fields and unusable saved plans', () => {
  expect(() => validateBrief({ company_brief: {}, interview_style_profile: { tone: {} } } as CompanyBrief)).toThrow('RESEARCH_BRIEF_FAILED')
  expect(() => validatePlan({ interview_plan: { blocks: [{ questions: [] }] } } as InterviewPlan)).toThrow('INTERVIEW_PLAN_FAILED')
})
