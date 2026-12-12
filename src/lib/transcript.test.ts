import { expect, it } from 'vitest'
import { formatTranscript, hasInterviewEvidence, parseTranscript } from './transcript'

it('preserves multiline answers and repeated speakers from copied interviews', () => {
  expect(parseTranscript('Entrevistador: Pergunta?\r\nVocê: Uma ideia.\r\n\r\nOutra.\r\nVocê: Mais.')).toEqual([
    { role: 'interviewer', text: 'Pergunta?', at: 0 },
    { role: 'candidate', text: 'Uma ideia.\n\nOutra.', at: 0 },
    { role: 'candidate', text: 'Mais.', at: 0 },
  ])
})
it('accepts English and ignores empty turns', () => {
  expect(parseTranscript('Interviewer: Hello\nYou: \nCandidate: Hi').map(t => t.role)).toEqual(['interviewer', 'candidate'])
})

it('round trips exported English and Portuguese turns without flattening paragraphs', () => {
  for (const candidate of ['You', 'Você', 'Candidato', 'Candidate']) {
    const entries = parseTranscript('Interviewer: Results?\nYou: 12.345678%.\n\nI verified it.')
    expect(parseTranscript(formatTranscript(entries, { candidate, interviewer: 'Entrevistador' }))).toEqual(entries)
  }
})

it('does not count speaker labels or interviewer-only speech as evidence', () => {
  expect(hasInterviewEvidence(parseTranscript('Interviewer: ' + 'a'.repeat(150)))).toBe(false)
  expect(hasInterviewEvidence(parseTranscript('Interviewer: ' + 'a'.repeat(70) + '\nYou: OK'))).toBe(false)
  expect(hasInterviewEvidence(parseTranscript('Interviewer: ' + 'a'.repeat(70) + '\nYou: ' + 'b'.repeat(10)))).toBe(true)
})
