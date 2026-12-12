import { afterEach, expect, it, vi } from 'vitest'
import { runAnalyst } from './agents'
import type { InterviewConfig } from '../types'
import { parseTranscript } from '../lib/transcript'

afterEach(() => vi.unstubAllGlobals())

it('returns an unscored report locally when the candidate never answered', async () => {
  const request = vi.fn()
  vi.stubGlobal('fetch', request)
  const entries = parseTranscript('Interviewer: ' + 'Please describe your goals. '.repeat(8) + '\nYou:   ')
  const result = await runAnalyst({ area: 'Produto', feedbackLanguage: 'pt-BR' } as InterviewConfig, null,
    entries, { provider: 'openai', model: 'gpt-6.2-sol' }, { openrouter: '' })
  expect(request).not.toHaveBeenCalled()
  expect(result.costUsd).toBe(0)
  expect(result.data.meta.evidence_status).toBe('insufficient')
  expect(result.data.executive_summary.overall_weighted_score_1_to_5).toBeNull()
})
