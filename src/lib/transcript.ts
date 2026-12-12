import type { TranscriptEntry } from '../types'

// Preserve paragraph breaks within a single turn, including pasted CRLF text.
export function parseTranscript(raw: string): TranscriptEntry[] {
  const turns: TranscriptEntry[] = []
  for (const line of raw.trim().split(/\r?\n/)) {
    const match = /^\s*(Entrevistador[a]?|Interviewer|Você|Voce|You|Candidat[oa]|Candidate)\s*:\s*(.*)$/i.exec(line)
    if (match) {
      turns.push({ role: /^(entrevistador|interviewer)/i.test(match[1]) ? 'interviewer' : 'candidate', text: match[2], at: 0 })
    } else if (turns.length) {
      turns[turns.length - 1].text += '\n' + line
    }
  }
  return turns.map(turn => ({ ...turn, text: turn.text.trim() })).filter(turn => turn.text)
}

export function formatTranscript(entries: TranscriptEntry[], roles: { candidate: string; interviewer: string }) {
  return entries.map(entry => roles[entry.role] + ': ' + entry.text).join('\n')
}

export function hasInterviewEvidence(entries: TranscriptEntry[]) {
  return entries.some(entry => entry.role === 'candidate' && entry.text.trim())
    && entries.reduce((length, entry) => length + entry.text.trim().length, 0) >= 80
}
