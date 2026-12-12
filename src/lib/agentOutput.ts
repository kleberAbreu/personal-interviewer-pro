import type { CompanyBrief, InterviewPlan, ReportData } from '../types'
import { extractJson } from './json'

const text = (value: unknown) => typeof value === 'string'
const optionalText = (value: unknown) => value == null || text(value)
const score = (value: unknown) => typeof value === 'number' && value >= 1 && value <= 5
const strings = (value: unknown) => Array.isArray(value) && value.every(text)
const object = (value: unknown) => value !== null && typeof value === 'object' && !Array.isArray(value)

// Check fields used by the ready screen for new and previously saved plans.
export function validateBrief(data: CompanyBrief) {
  const style = data?.interview_style_profile
  if (!object(data?.company_brief) || !optionalText(data.company_identification?.company_name)
    || !optionalText(style?.tone) || (style?.strictness_level != null && !score(style.strictness_level))) {
    throw new Error('RESEARCH_BRIEF_FAILED')
  }
}

export function validatePlan(data: InterviewPlan) {
  const blocks = data?.interview_plan?.blocks
  if (!optionalText(data?.metadata?.seniority_inferred?.level) || !Array.isArray(blocks)
    || !blocks.every(block => Array.isArray(block?.questions) && block.questions.every(q =>
      typeof q?.primary_question === 'string' && q.primary_question.trim()))
    || !blocks.some(block => block.questions.length)) {
    throw new Error('INTERVIEW_PLAN_FAILED')
  }
}

export function parseReport(raw: string): ReportData {
  const parsed = extractJson<ReportData & { report_data?: ReportData }>(raw)
  const data = parsed.report_data ?? parsed
  const { meta, executive_summary: summary, key_moments: moments, competency_breakdown: skills,
    question_level_feedback: questions, two_week_training_plan: plan } = data
  const validScore = (value: unknown) => value === null || (meta.evidence_status !== 'insufficient' && score(value))

  // Every value rendered by ReportView must be safe to display. Reject the
  // entire result before leaving the retry screen, including collapsed details.
  if (!text(meta?.role_title) || !text(meta?.seniority_expected?.level)
    || !['sufficient', 'partial', 'insufficient'].includes(meta.evidence_status)
    || !text(summary?.summary_text) || !validScore(summary.overall_weighted_score_1_to_5)
    || !Array.isArray(summary.top_strengths) || !summary.top_strengths.every(s =>
      text(s?.title) && text(s.why_it_matters) && optionalText(s.evidence_quote))
    || !Array.isArray(summary.top_gaps) || !summary.top_gaps.every(g =>
      text(g?.title) && text(g.impact) && optionalText(g.evidence_quote))
    || !Array.isArray(moments) || !moments.every(m => text(m?.timestamp_context) && text(m.situation)
      && text(m.candidate_action) && text(m.impact_analysis) && optionalText(m.transcript_quote))
    || !Array.isArray(skills) || !skills.every(c => text(c?.competency) && validScore(c.score_1_to_5)
      && strings(c.what_went_well) && strings(c.what_to_improve))
    || !Array.isArray(questions) || !questions.every(q =>
      text(q?.question_summary) && strings(q.issues_detected) && optionalText(q.example_improved_answer))
    || !Array.isArray(plan?.weekly_goals) || !plan.weekly_goals.every(w =>
      (w?.week === 1 || w?.week === 2) && strings(w.goals))) {
    throw new Error('REPORT_INVALID')
  }
  return data
}
