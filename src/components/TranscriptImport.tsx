import { useState } from 'react'
import { hasInterviewEvidence, parseTranscript } from '../lib/transcript'
import type { TranscriptEntry } from '../types'
import { Button, inputCls } from './ui'

export default function TranscriptImport({ pt, model, submit }: {
  pt: boolean
  model: string
  submit: (entries: TranscriptEntry[]) => void
}) {
  const [text, setText] = useState('')
  const turns = parseTranscript(text)
  const answers = turns.filter(t => t.role === 'candidate').length
  return <details className="mb-5 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
    <summary className="cursor-pointer font-semibold text-emerald-300">
      {pt ? 'Gerar relatório de uma transcrição' : 'Generate a report from a transcript'}
    </summary>
    <p className="my-3 text-sm text-slate-300">{pt
      ? 'Confira a vaga, o currículo, os pesos e o idioma nesta tela. Ao gerar, o app envia o contexto e a conversa ao analista selecionado. Há consumo de API. Nenhuma entrevista será iniciada.'
      : 'Check the role, résumé, weights and language on this page. Generating sends the context and conversation to the selected analyst and uses API credits. No interview will start.'}</p>
    <textarea className={inputCls + ' h-40'} value={text} onChange={e => setText(e.target.value)}
      aria-label={pt ? 'Transcrição copiada' : 'Copied transcript'}
      placeholder={pt ? 'Entrevistador: …\nVocê: …' : 'Interviewer: …\nYou: …'} />
    <p className="my-3 text-sm">{model} · {answers} {pt ? 'respostas identificadas' : 'answers detected'}</p>
    {text.trim() && (!answers || answers === turns.length) && <p role="alert" className="mb-3 text-amber-200">
      {pt ? 'Identifique as falas com “Entrevistador” e “Você”, seguidos de dois-pontos.' : 'Label each turn with “Interviewer” or “You” followed by a colon.'}
    </p>}
    {!!answers && answers < turns.length && !hasInterviewEvidence(turns) && <p role="alert" className="mb-3 text-amber-200">
      {pt ? 'Cole ao menos 80 caracteres de conversa, sem contar os nomes dos participantes.' : 'Paste at least 80 characters of conversation, excluding speaker labels.'}
    </p>}
    <Button disabled={!hasInterviewEvidence(turns) || answers === turns.length} onClick={() => submit(turns)}>
      {pt ? 'Gerar somente o relatório' : 'Generate report only'}
    </Button>
  </details>
}
