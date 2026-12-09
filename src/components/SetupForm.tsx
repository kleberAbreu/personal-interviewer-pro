import { useState } from 'react'
import { Bot, BrainCircuit, Briefcase, FileText, Flame, Globe2, Mic2, ArrowRight, SlidersHorizontal, Timer, UserRound, Waves } from 'lucide-react'
import { modelInfo, compatibleVoice, supportsAffectiveDialog, supportsVoiceReasoning, voicesForModel } from '../config/models'
import { areaLabels, interviewTypeLabels, setupCopy } from '../i18n'
import VoicePreview from './VoicePreview'
import TranscriptImport from './TranscriptImport'
import type { TranscriptEntry } from '../types'
import InterviewLibrary from './InterviewLibrary'
import { interviewSettings, readPresets, sameSnapshot } from '../lib/presets'
import type { Preset } from '../lib/presets'
import { useSettings } from '../store'
import type { Area, InterviewConfig, InterviewType, Language, VoiceExpressiveness, VoiceReasoningMode, Weights } from '../types'
import { Button, Card, Field, SectionTitle, Select, inputCls } from './ui'

const AREAS: Area[] = ['Software', 'Produto', 'Dados', 'Comercial', 'Outra']
const TYPES: InterviewType[] = ['RH', 'Tecnica', 'Case', 'Mista']
const DRAFT_KEY = 'pip-setup-draft-v1'

const DEFAULT_WEIGHTS: Weights = { communication: 20, technical: 30, cultureFit: 15, structure: 15, depth: 20 }

function blankConfig(): InterviewConfig {
  return {
    area: 'Software', interviewType: 'Mista', interviewLanguage: 'pt-BR', feedbackLanguage: 'pt-BR',
    stressMode: false, candidateMode: 'human', voiceName: '', voiceReasoningMode: 'balanced',
    voiceExpressiveness: 'standard', duration: 30, weights: DEFAULT_WEIGHTS, jobDescription: '', cvText: '',
  }
}

function loadDraft() {
  let draft: Partial<InterviewConfig> & { presetId?: string } = {}
  try { draft = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? '{}') ?? {} } catch { /* use defaults */ }
  const { presetId, ...fields } = draft
  return { presetId, fields: { ...blankConfig(), ...fields } }
}

export default function SetupForm({ onStart, onImport }: {
  onImport: (config: InterviewConfig, entries: TranscriptEntry[]) => void
  onStart: (config: InterviewConfig, preset?: Preset, reuse?: boolean) => void
}) {
  const settings = useSettings()
  const interviewerRef = settings.models.interviewer
  const uiLanguage = settings.uiLanguage
  const pt = uiLanguage === 'pt-BR'
  const t = setupCopy[uiLanguage]
  const voices = voicesForModel(interviewerRef)
  const reasoningAvailable = supportsVoiceReasoning(interviewerRef)
  const expressiveAvailable = supportsAffectiveDialog(interviewerRef)
  const [draft, setDraftState] = useState(loadDraft)
  const [entries, setEntries] = useState(() => { try { return readPresets() } catch { return null } })
  const [reuse, setReuse] = useState(true)
  const [draftError, setDraftError] = useState(false)
  const active = entries?.find(p => p.id === draft.presetId)
  const { area, customArea, interviewType, interviewLanguage, feedbackLanguage, stressMode, candidateMode,
    voiceName, voiceReasoningMode, voiceExpressiveness, duration, weights, jobDescription, cvText } = draft.fields
  function update<K extends keyof InterviewConfig>(key: K, value: InterviewConfig[K]) {
    setDraft({ ...draft, fields: { ...draft.fields, [key]: value } })
  }

  // Voz precisa pertencer ao engine atual: derivamos em render em vez de corrigir
  // por efeito (evita setState síncrono em useEffect / cascading renders).
  const selectedVoiceName = compatibleVoice(interviewerRef, voiceName)
  const selectedExpressiveness = expressiveAvailable ? voiceExpressiveness : 'standard'

  const config: InterviewConfig = {
    area, customArea: customArea || undefined, interviewType,
    interviewLanguage, feedbackLanguage, stressMode, candidateMode, voiceName: selectedVoiceName,
    voiceReasoningMode, voiceExpressiveness: selectedExpressiveness,
    ...(draft.fields.sensitivity && draft.fields.sensitivity !== 'low' ? { sensitivity: draft.fields.sensitivity } : {}),
    ...(draft.fields.turnMode === 'manual' ? { turnMode: 'manual' as const } : {}),
    duration, weights, jobDescription, cvText,
  }

  const snapshot = { config, settings: interviewSettings(settings) }
  const matching = active && sameSnapshot(active, snapshot) ? active : undefined
  function setDraft(next: typeof draft) {
    setDraftState(next)
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...next.fields, presetId: next.presetId }))
      setDraftError(false)
    } catch { setDraftError(true) }
  }

  const hasJobDescription = jobDescription.trim().length > 30
  const hasCandidateResume = candidateMode === 'human' || cvText.trim().length >= 100
  const canStart = hasJobDescription && hasCandidateResume

  return (
    <div className="workspace">
      <div className="page-heading">
        <p className="eyebrow">{uiLanguage === 'pt-BR' ? 'Novo treino' : 'New practice session'}</p>
        <h2>{uiLanguage === 'pt-BR' ? 'Prepare sua entrevista' : 'Prepare your interview'}</h2>
        <p>{uiLanguage === 'pt-BR'
          ? 'Ouça cada pergunta e peça esclarecimentos se precisar. A transcrição fica disponível no relatório.'
          : 'Listen to each question and ask for clarification if needed. The transcript is available in your report.'}</p>
      </div>
      {draftError && <p role="alert">{pt ? 'Não foi possível guardar o rascunho neste navegador.' : 'Could not store the draft in this browser.'}</p>}
      {entries ? <InterviewLibrary key={active?.id ?? 'draft'} entries={entries} active={active} snapshot={snapshot}
        onChange={(next, selected) => {
          setEntries(next)
          setDraft({ ...draft, presetId: selected?.id })
          setReuse(true)
        }}
        onNew={() => {
          settings.resetInterviewerTemplate()
          settings.setExtraInstructions('')
          setDraft({ fields: blankConfig(), presetId: undefined })
          setReuse(true)
        }}
        onLoad={preset => {
          useSettings.setState(interviewSettings(preset.settings))
          setDraft({ fields: preset.config, presetId: preset.id })
          setReuse(true)
        }}
      /> : <p role="alert">{pt ? 'Não foi possível abrir as entrevistas salvas neste navegador.' : 'Could not open saved interviews in this browser.'}</p>}
      <TranscriptImport pt={pt} model={settings.models.analyst.provider + ' · ' + settings.models.analyst.model}
        submit={entries => onImport(config, entries)} />
      <div className="setup-grid">
        <section className="space-y-5">
          <Card className="p-6 space-y-6">
            <SectionTitle icon={<Briefcase className="w-4 h-4" />}>{t.jobContext}</SectionTitle>
            <div className="grid md:grid-cols-2 gap-4">
              <Field label={t.area}>
                <Select
                  value={area}
                  options={AREAS.map((item) => ({ value: item, label: areaLabels[uiLanguage][item] }))}
                  onChange={(next) => update('area', next as Area)}
                  ariaLabel={t.area}
                />
              </Field>
              <Field label={t.interviewType}>
                <Select
                  value={interviewType}
                  options={TYPES.map((item) => ({ value: item, label: interviewTypeLabels[uiLanguage][item] }))}
                  onChange={(next) => update('interviewType', next as InterviewType)}
                  ariaLabel={t.interviewType}
                />
              </Field>
            </div>
            {area === 'Outra' && (
              <Field label={t.customArea}>
                <input className={inputCls} value={customArea ?? ''} onChange={(e) => update('customArea', e.target.value)} placeholder={t.customAreaPlaceholder} />
              </Field>
            )}
            <Field label={t.jd} hint={t.jdHint}>
              <textarea
                className={`${inputCls} h-36 resize-y`}
                value={jobDescription}
                onChange={(e) => update('jobDescription', e.target.value)}
                placeholder={t.jdPlaceholder}
              />
            </Field>
            <Field label={t.cv} hint={t.cvHint}>
              <textarea
                className={`${inputCls} h-28 resize-y`}
                value={cvText}
                onChange={(e) => update('cvText', e.target.value)}
                placeholder={t.cvPlaceholder}
              />
            </Field>
          </Card>

          <details className="weights print-card p-6">
            <summary><SlidersHorizontal className="w-5 h-5" />{t.weights}</summary>
            <div className="grid md:grid-cols-2 gap-x-8 gap-y-4">
              {(Object.keys(weights) as Array<keyof Weights>).map((k) => (
                <div key={k}>
                  <div className="flex justify-between text-sm mb-1">
                    <span className="text-slate-300">{t.weightLabels[k]}</span>
                    <span className="text-emerald-400 font-mono">{weights[k]}%</span>
                  </div>
                  <input
                    aria-label={t.weightLabels[k]} aria-valuetext={weights[k] + "%"}
                    type="range" min={0} max={50} step={5}
                    value={weights[k]}
                    onChange={(e) => update('weights', { ...weights, [k]: Number(e.target.value) })}
                    className="w-full accent-emerald-500"
                  />
                </div>
              ))}
            </div>
          </details>
        </section>
        <section className="session-options">
          <div className="session-summary">
            <div className="session-info">
              <p className="eyebrow">{uiLanguage === 'pt-BR' ? 'Sua sessão' : 'Your session'}</p>
              <strong>{duration} min · {interviewLanguage === 'pt-BR' ? t.portuguese : t.english}</strong>
              <p>{selectedVoiceName} · {modelInfo(interviewerRef)?.label}</p>
            </div>
            {active && !matching && <p className="mt-3 text-sm text-amber-200">{pt
              ? 'Atualize a configuração ou salve uma cópia para guardar o roteiro deste treino.'
              : 'Update the configuration or save a copy to keep this practice plan.'}</p>}
            {matching && <div className="mt-3 text-sm text-slate-300">
              {matching.preparation ? <>
                <label className="flex items-center gap-2 font-semibold">
                  <input type="checkbox" className="size-4" checked={reuse} onChange={e => setReuse(e.target.checked)} />
                  {pt ? 'Reutilizar o roteiro salvo' : 'Reuse saved plan'}
                </label>
                <p className="mt-1">{reuse
                  ? (pt ? 'A conversa pode variar conforme suas respostas.' : 'The conversation may vary with your answers.')
                  : (pt ? 'Ao preparar, o novo roteiro substituirá o anterior.' : 'Preparing will replace the previous plan.')}</p>
              </> : (pt ? 'Ao preparar, o roteiro ficará salvo para os próximos treinos.' : 'Preparing will save the plan for future practice.')}
            </div>}
            <div className="setup-action">
              <Button onClick={() => onStart(config, matching, reuse)} disabled={!canStart} className="px-10 py-4 text-base rounded-full">
                <span className="flex items-center gap-2">
                  {t.start}
                  <ArrowRight className="w-5 h-5" />
                </span>
              </Button>
            </div>
            {!canStart && (
              <p className="text-center text-xs text-slate-500 mt-3 flex items-center justify-center gap-1">
                <FileText className="w-3 h-3" /> {hasJobDescription ? t.candidate.needResume : t.needJd}
              </p>
            )}
          </div>
          <Card className="p-6 space-y-4">
            <SectionTitle icon={<Bot className="w-4 h-4" />}>{t.candidate.title}</SectionTitle>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={candidateMode === 'human'}
                onClick={() => update('candidateMode', 'human')}
                className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-sm font-semibold border transition-all ${
                  candidateMode === 'human'
                    ? 'bg-emerald-500/10 border-emerald-400 text-emerald-200'
                    : 'bg-slate-950/60 border-slate-700 text-slate-400 hover:border-slate-500'
                }`}
              >
                <UserRound className="w-4 h-4" /> {t.candidate.human}
              </button>
              <button
                type="button"
                aria-pressed={candidateMode === 'ai'}
                onClick={() => update('candidateMode', 'ai')}
                className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-sm font-semibold border transition-all ${
                  candidateMode === 'ai'
                    ? 'bg-emerald-500/10 border-emerald-400 text-emerald-200'
                    : 'bg-slate-950/60 border-slate-700 text-slate-400 hover:border-slate-500'
                }`}
              >
                <Bot className="w-4 h-4" /> {t.candidate.ai}
              </button>
            </div>
            {candidateMode === 'human' && (
              <Field label={pt ? 'Quando a entrevistadora responde' : 'When the interviewer responds'}
                hint={draft.fields.turnMode === 'manual'
                  ? (pt ? 'Fale no seu ritmo. Toque em “Concluí minha resposta” quando terminar.' : 'Speak at your own pace. Select “I’ve finished my answer” when ready.')
                  : (pt ? 'Você pode fazer pausas para pensar. Para interromper, basta começar a falar.' : 'The interviewer allows time for pauses. Start speaking to interrupt a question.')}>
                <Select value={draft.fields.turnMode ?? 'automatic'} ariaLabel={pt ? 'Quando a entrevistadora responde' : 'When the interviewer responds'}
                  options={[
                    { value: 'automatic', label: pt ? 'Automaticamente' : 'Automatically' },
                    { value: 'manual', label: pt ? 'Só quando eu concluir' : 'Only when I confirm' },
                  ]} onChange={v => update('turnMode', v === 'manual' ? 'manual' : 'automatic')} />
              </Field>
            )}
            {candidateMode === 'human' && draft.fields.turnMode !== 'manual' && (
              <Field label={pt ? 'Sensibilidade à interrupção por voz' : 'Voice interruption sensitivity'}
                hint={pt ? 'Na baixa, a pergunta continua em volume menor enquanto o app confirma sua fala. Aumente se quiser interromper mais rápido. Isso não muda o tempo para responder.'
                  : 'Low briefly lowers the question volume while checking for speech. Increase sensitivity for faster interruptions. Your answer time stays the same.'}>
                <Select value={draft.fields.sensitivity ?? 'low'} ariaLabel={pt ? 'Sensibilidade à interrupção por voz' : 'Voice interruption sensitivity'}
                  options={[
                    { value: 'low', label: pt ? 'Baixa (padrão)' : 'Low (default)' },
                    { value: 'medium', label: pt ? 'Média' : 'Medium' },
                    { value: 'high', label: pt ? 'Alta' : 'High' },
                  ]} onChange={v => update('sensitivity', v === 'high' || v === 'medium' ? v : 'low')} />
              </Field>
            )}
            {candidateMode === 'ai' && (
              <p className="text-xs text-emerald-300/90 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-3 py-2">
                {t.candidate.hint}
              </p>
            )}
          </Card>

          <Card className="p-6 space-y-6">
            <SectionTitle icon={<Globe2 className="w-4 h-4" />}>{t.languageVoice}</SectionTitle>
            <div className="grid gap-4">
              <Field label={t.interviewLanguage} hint={t.interviewLanguageHint}>
                <div className="grid grid-cols-2 gap-2">
                  {(['pt-BR', 'en-US'] as Language[]).map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      aria-pressed={interviewLanguage === lang}
                      onClick={() => update('interviewLanguage', lang)}
                      className={`px-3 py-2.5 rounded-xl text-sm font-semibold border transition-all ${
                        interviewLanguage === lang
                          ? 'bg-emerald-500/10 border-emerald-400 text-emerald-200'
                          : 'bg-slate-950/60 border-slate-700 text-slate-400 hover:border-slate-500'
                      }`}
                    >
                      {lang === 'pt-BR' ? `🇧🇷 ${t.portuguese}` : `🇺🇸 ${t.english}`}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label={t.feedbackLanguage} hint={t.feedbackLanguageHint}>
                <Select
                  value={feedbackLanguage}
                  options={[
                    { value: 'pt-BR', label: t.reportPt },
                    { value: 'en-US', label: t.reportEn },
                  ]}
                  onChange={(next) => update('feedbackLanguage', next as Language)}
                  ariaLabel={t.feedbackLanguage}
                />
              </Field>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <span className="block text-sm font-medium text-slate-300 mb-1.5">{t.voice}</span>
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                  <div className="min-w-0">
                    <Select
                      value={selectedVoiceName}
                      options={voices.map((voice) => ({ value: voice, label: voice }))}
                      onChange={next => update('voiceName', next)}
                      ariaLabel={t.voice}
                      leadingIcon={<Mic2 className="w-4 h-4" />}
                    />
                  </div>
                  <VoicePreview key={[interviewerRef.model, selectedVoiceName, interviewLanguage, selectedExpressiveness, voiceReasoningMode].join(':')}
                    model={interviewerRef} voice={selectedVoiceName} language={interviewLanguage}
                    reasoning={voiceReasoningMode} expressiveness={selectedExpressiveness} pt={pt} />
                </div>
                <p className="mt-2 text-xs text-slate-400">
                  {pt ? 'A amostra usa a voz de IA no idioma da entrevista e pode gerar uma pequena cobrança na API.'
                    : 'The AI voice sample uses the interview language and may incur a small API charge.'}
                </p>
              </div>
              <Field label={t.duration}>
                <Select
                  value={String(duration)}
                  options={[15, 30, 45].map((minutes) => ({
                    value: String(minutes),
                    label: `${minutes} ${t.minutes}`,
                  }))}
                  onChange={(next) => update('duration', Number(next) as 15 | 30 | 45)}
                  ariaLabel={t.duration}
                  leadingIcon={<Timer className="w-4 h-4" />}
                />
              </Field>
              <Field label={t.stressMode} hint={t.stressHint}>
                <button
                  type="button"
                  onClick={() => update('stressMode', !stressMode)}
                  className={`w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-sm font-semibold border transition-all ${
                    stressMode
                      ? 'bg-red-600/20 border-red-500/50 text-red-300'
                      : 'bg-slate-950/60 border-slate-700 text-slate-400 hover:border-slate-500'
                  }`}
                >
                  <Flame className="w-4 h-4" />
                  {stressMode ? t.enabled : t.disabled}
                </button>
              </Field>
            </div>
            <details className="advanced">
              <summary>{uiLanguage === 'pt-BR' ? 'Ajustes da voz' : 'Voice settings'}</summary>
              <div className="grid gap-4 mt-4">
                <Field label={t.reasoning} hint={reasoningAvailable ? t.reasoningHint : t.reasoningUnavailable}>
                  <div className="grid grid-cols-3 gap-2">
                    {(['fast', 'balanced', 'deep'] as VoiceReasoningMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        disabled={!reasoningAvailable}
                        onClick={() => update('voiceReasoningMode', mode)}
                        className={`min-w-0 px-2 py-2 rounded-lg text-xs font-semibold border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                          voiceReasoningMode === mode && reasoningAvailable
                            ? 'bg-emerald-500/10 border-emerald-400 text-emerald-200'
                            : 'bg-slate-950/60 border-slate-700 text-slate-400'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1"><BrainCircuit className="w-3.5 h-3.5" /> {t.reasoningModes[mode]}</span>
                      </button>
                    ))}
                  </div>
                </Field>
                <Field label={t.expressiveness} hint={expressiveAvailable ? t.expressivenessHint : t.expressivenessUnavailable}>
                  <div className="grid grid-cols-2 gap-2">
                    {(['standard', 'expressive'] as VoiceExpressiveness[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        disabled={mode === 'expressive' && !expressiveAvailable}
                        onClick={() => update('voiceExpressiveness', mode)}
                        className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                          selectedExpressiveness === mode
                            ? 'bg-emerald-600/30 border-emerald-500/60 text-emerald-100'
                            : 'bg-slate-950/60 border-slate-700 text-slate-400'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5"><Waves className="w-3.5 h-3.5" /> {t.expressivenessModes[mode]}</span>
                      </button>
                    ))}
                  </div>
                </Field>
              </div>
            </details>
          </Card>

        </section>
      </div>
    </div>
  )
}
