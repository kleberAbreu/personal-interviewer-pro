import { expect, it } from 'vitest'
import { parseTranscript } from './transcript'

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
