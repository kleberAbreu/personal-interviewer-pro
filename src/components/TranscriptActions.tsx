import { useState } from 'react'
import { Copy, Download } from 'lucide-react'
import { appCopy } from '../i18n'
import { formatTranscript } from '../lib/transcript'
import { useSettings } from '../store'
import type { TranscriptEntry } from '../types'
import { Button } from './ui'

export default function TranscriptActions({ entries, ai }: { entries: TranscriptEntry[]; ai: boolean }) {
  const lang = useSettings(s => s.uiLanguage)
  const pt = lang === 'pt-BR'
  const t = appCopy[lang]
  const [status, setStatus] = useState<'copied' | 'blocked' | null>(null)
  if (!entries.length) return null

  function text() {
    const roles = t.transcriptRoles
    return formatTranscript(entries, { interviewer: roles.interviewer, candidate: ai ? roles.candidate : roles.you })
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text())
      setStatus('copied')
    } catch {
      setStatus('blocked')
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([text()], { type: 'text/plain;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = pt ? 'transcricao.txt' : 'transcript.txt'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <div className="flex flex-wrap justify-center gap-2 no-print">
      <Button variant="secondary" onClick={copy}>
        <span className="flex gap-2 items-center"><Copy className="size-4" />{t.errors.copyTranscript}</span>
      </Button>
      <Button variant="secondary" onClick={download}>
        <span className="flex gap-2 items-center"><Download className="size-4" />{pt ? 'Baixar .txt' : 'Download .txt'}</span>
      </Button>
      {status && <p role="status" className="w-full text-center text-sm text-slate-300">
        {status === 'copied'
          ? (pt ? 'Transcrição copiada.' : 'Transcript copied.')
          : (pt ? 'Não foi possível copiar. Baixe a transcrição em .txt.' : 'Could not copy. Download the transcript as a .txt file.')}
      </p>}
    </div>
  )
}
