import { useEffect, useRef, useState } from 'react'
import { LoaderCircle, Square, Volume2 } from 'lucide-react'
import { previewVoice } from '../voice/preview'
import type { PreviewOptions, PreviewState } from '../voice/preview'

export default function VoicePreview({ pt, ...options }: PreviewOptions & { pt: boolean }) {
  const [state, setState] = useState<PreviewState>('idle')
  const stop = useRef<(() => void) | undefined>(undefined)
  useEffect(() => () => stop.current?.(), [])
  const active = state === 'loading' || state === 'playing'
  const provider = options.model.provider === 'openai' ? 'OpenAI' : 'Gemini'
  const language = options.language === 'pt-BR' ? (pt ? 'português' : 'Portuguese') : (pt ? 'inglês' : 'English')
  const label = active ? (pt ? 'Parar amostra' : 'Stop sample')
    : (pt ? `Ouvir ${options.voice} em ${language}` : `Preview ${options.voice} in ${language}`)
  const message = state === 'missing-key'
    ? (pt ? `Configure a chave da ${provider} para ouvir a amostra.` : `Add your ${provider} key to hear the sample.`)
    : state === 'error'
      ? (pt ? 'Não foi possível tocar a amostra. Confira a chave, a conexão e a permissão de áudio.'
        : 'Could not play the sample. Check your key, connection and audio permissions.')
      : ''
  return (
    <div className="contents">
      <button type="button" title={label} aria-label={label}
        className="min-h-11 flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 text-sm font-semibold text-emerald-300 hover:bg-emerald-500/20"
        onClick={() => {
          if (active) stop.current?.()
          else stop.current = previewVoice(options, setState)
        }}>
        {state === 'loading' ? <LoaderCircle className="size-4 motion-safe:animate-spin" />
          : active ? <Square className="size-4" /> : <Volume2 className="size-4" />}
        {active ? (pt ? 'Parar' : 'Stop') : (pt ? 'Ouvir' : 'Play')}
      </button>
      <span className="sr-only" role="status">{state === 'loading' ? (pt ? 'Gerando amostra' : 'Generating sample')
        : state === 'playing' ? (pt ? 'Reproduzindo amostra' : 'Playing sample') : ''}</span>
      {message && <p role="alert" className="col-span-2 text-sm text-amber-200">{message}</p>}
    </div>
  )
}
