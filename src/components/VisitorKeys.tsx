import { visitorKeys } from '../publicAccess'
import { useSettings } from '../store'
import { Button, Field, inputCls } from './ui'

export function VisitorKeys() {
  const pt = useSettings(s => s.uiLanguage === 'pt-BR')
  const openrouter = useSettings(s => s.keys.openrouter)
  const setKey = useSettings(s => s.setKey)
  const keys = { ...visitorKeys(), openrouter }
  const providers = [
    ['openai', 'OpenAI', 'https://platform.openai.com/api-keys', pt ? 'Para a entrevista padrão, com texto e voz.' : 'For the default text and voice interview.'],
    ['gemini', 'Google Gemini', 'https://aistudio.google.com/apikey', pt ? 'Para voz Gemini ou modo espectador.' : 'For Gemini voice or spectator mode.'],
    ['openrouter', 'OpenRouter', 'https://openrouter.ai/settings/keys', pt ? 'Opcional para modelos de texto.' : 'Optional for text models.'],
  ] as const
  return <div className="space-y-5 text-sm">
    <p>{pt
      ? 'Use suas próprias chaves. O provedor cobra o consumo na sua conta. Para começar com a configuração padrão, basta uma chave da OpenAI com acesso à API de voz.'
      : 'Use your own keys. Providers bill your account. The default setup requires only an OpenAI key with voice API access.'}</p>
    <p className="text-slate-300">{pt
      ? 'As chaves ficam na memória desta aba até você limpar ou recarregar. O servidor encaminha as solicitações à OpenAI e ao Google sem salvar as chaves. O navegador acessa a OpenRouter diretamente. Evite dados confidenciais. O rascunho e as entrevistas salvas, incluindo o currículo, permanecem neste navegador.'
      : 'Keys stay in this tab until cleared or reloaded. The server forwards requests to OpenAI and Google without saving keys. Your browser contacts OpenRouter directly. Avoid confidential data. Drafts and saved interviews, including résumés, remain in this browser.'}</p>
    {providers.map(([id, label, url, hint]) => <div key={id}>
      <Field label={label} hint={hint}>
        <input className={inputCls} type="password" autoComplete="off" spellCheck={false} value={keys[id]}
          placeholder={pt ? 'Cole sua chave de API' : 'Paste your API key'}
          onChange={e => id === 'openrouter' ? setKey(id, e.target.value.trim()) : visitorKeys.setState({ [id]: e.target.value.trim() })} />
      </Field>
      <a className="inline-block mt-1 text-emerald-300 underline" href={url} target="_blank" rel="noopener noreferrer">{pt ? 'Obter chave' : 'Get key'} · {label}</a>
    </div>)}
    <Button variant="secondary" onClick={() => { visitorKeys.setState({ openai: '', gemini: '' }); setKey('openrouter', '') }}>
      {pt ? 'Limpar todas as chaves' : 'Clear all keys'}
    </Button>
  </div>
}
