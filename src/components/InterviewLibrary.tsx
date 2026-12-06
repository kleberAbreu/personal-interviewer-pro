import { useState } from 'react'
import { Bookmark, Copy, Save, Trash2 } from 'lucide-react'
import { useSettings } from '../store'
import { samePlanningInputs, sameSnapshot, writePreset } from '../lib/presets'
import type { Preset, Snapshot } from '../lib/presets'
import { Button, Card, Field, Select, inputCls } from './ui'
import PromptEditor from './PromptEditor'

interface Props {
  entries: Preset[]
  active?: Preset
  snapshot: Snapshot
  onChange: (entries: Preset[], active?: Preset) => void
  onNew: () => void
  onLoad: (preset: Preset) => void
}

export default function InterviewLibrary({ entries, active, snapshot, onChange, onNew, onLoad }: Props) {
  const pt = useSettings(s => s.uiLanguage === 'pt-BR')
  const [name, setName] = useState(active?.name ?? '')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const title = pt ? 'Minhas entrevistas' : 'My interviews'
  const changed = active && (!sameSnapshot(active, snapshot) || active.name !== name.trim())
  const storageError = pt ? 'Não foi possível salvar. Confira o espaço do navegador ou recarregue se editou em outra aba.' : 'Could not save. Check browser storage or reload if you edited in another tab.'
  const duplicate = pt ? 'Escolha outro nome para esta entrevista.' : 'Choose a different interview name.'

  function save(copy: boolean) {
    const previous = copy ? undefined : active
    let label = name.trim()
    if (copy && label === active?.name) {
      const base = label.slice(0, 80) + (pt ? ' · Cópia' : ' · Copy')
      label = base
      let n = 2
      while (entries.some(p => p.name.toLowerCase() === label.toLowerCase())) label = base + ' ' + n++
    }
    if (!label) return
    const next: Preset = {
      ...snapshot, id: previous?.id ?? crypto.randomUUID(), name: label,
      preparation: active && samePlanningInputs(active, snapshot) ? active.preparation : undefined,
    }
    if (previous?.preparation && !next.preparation && !window.confirm(pt
      ? 'Esta alteração exige um novo roteiro. Atualizar remove o roteiro anterior. Para mantê-lo, cancele e salve uma cópia.'
      : 'This change requires a new plan. Updating removes the previous plan. Cancel and save a copy to keep it.')) return
    try {
      const updated = writePreset(previous, next)
      setName(label)
      setNotice(pt ? 'Alterações salvas.' : 'Changes saved.')
      setError('')
      onChange(updated, next)
    } catch (e) {
      setError(e instanceof Error && e.message === 'duplicate' ? duplicate : storageError)
    }
  }

  function remove() {
    if (!active || !window.confirm(pt
      ? `Excluir “${active.name}” e seu roteiro? Os campos atuais ficarão como rascunho.`
      : `Delete “${active.name}” and its plan? Current fields will remain as a draft.`)) return
    try { onChange(writePreset(active)) } catch { setError(storageError) }
  }

  function load(id: string) {
    const target = entries.find(p => p.id === id)
    if (!target) return
    if ((changed || !active) && !window.confirm(pt
      ? 'Carregar esta entrevista substitui o rascunho, os modelos e os prompts em uso. Continuar?'
      : 'Loading replaces the draft, active models and prompts. Continue?')) return
    setName(target.name)
    setError('')
    setNotice('')
    onLoad(target)
  }

  return (
    <Card className="library p-5 mb-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-4">
          <h3><Bookmark />{title}</h3>
          {entries.length > 0 && <button className="text-sm font-semibold text-emerald-300" onClick={() => {
            if (window.confirm(pt
              ? 'Começar um treino em branco? O rascunho e os prompts atuais serão substituídos. As entrevistas salvas e os modelos serão mantidos.'
              : 'Start a blank practice? This replaces the current draft and prompts. Saved interviews and model choices are kept.')) {
              setName('')
              setNotice('')
              setError('')
              onNew()
            }
          }}>{pt ? '+ Nova' : '+ New'}</button>}
        </div>
        <span className="text-xs text-slate-400">{pt ? 'Salvas apenas neste navegador, incluindo o currículo. Sem chaves de API.' : 'Saved only in this browser, including your résumé. API keys are excluded.'}</span>
      </div>
      <div className="library-controls">
        {entries.length > 0 && <div>
          <span className="block text-sm font-medium text-slate-300 mb-1.5">{pt ? 'Carregar entrevista' : 'Load interview'}</span>
          <Select ariaLabel={title} value={active?.id ?? ''} onChange={load}
          options={[...(!active ? [{ value: '', label: pt ? 'Carregar entrevista' : 'Load interview', disabled: true }] : []),
            ...entries.map(p => ({ value: p.id, label: p.name }))]} />
        </div>}
        <Field label={pt ? 'Nome da entrevista' : 'Interview name'}>
          <input className={inputCls} aria-label={pt ? 'Nome da entrevista' : 'Interview name'} maxLength={100}
          placeholder={pt ? 'Nome do treino, como Liderança · Etapa final' : 'Practice name, e.g. Leadership · Final round'}
          value={name} onChange={e => { setName(e.target.value); setError(''); setNotice('') }} />
        </Field>
        <Button disabled={!name.trim()} onClick={() => save(false)}>
          <Save />{active ? (pt ? 'Atualizar' : 'Update') : (pt ? 'Salvar' : 'Save')}
        </Button>
        {active && <>
          <Button variant="secondary" disabled={!name.trim()} onClick={() => save(true)}>
            <Copy />{pt ? 'Salvar cópia' : 'Save copy'}
          </Button>
          <button type="button" className="text-red-300 px-3" aria-label={pt ? 'Excluir entrevista' : 'Delete interview'}
            title={pt ? 'Excluir entrevista' : 'Delete interview'} onClick={remove}><Trash2 /></button>
        </>}
      </div>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      <div className="text-sm text-slate-300" role="status">
        {changed ? <>{pt ? 'Alterações não salvas.' : 'Unsaved changes.'}
          <button className="ml-2 underline" onClick={() => load(active.id)}>{pt ? 'Desfazer' : 'Revert'}</button></>
          : active && (notice || (pt ? 'Edite o nome, os prompts e os campos do treino. Clique em Atualizar para salvar.' : 'Edit the name, prompts and practice fields. Select Update to save.'))}
      </div>
      <details className="text-sm">
        <summary className="text-emerald-300 font-semibold">{pt ? 'Prompts da entrevista' : 'Interview prompts'}
          {snapshot.settings.extraInstructions.trim() && (pt ? ' · Instruções personalizadas' : ' · Custom instructions')}
        </summary>
        <div className="mt-4"><PromptEditor /></div>
      </details>
    </Card>
  )
}
