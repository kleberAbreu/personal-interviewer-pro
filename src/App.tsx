import { publicAccess, visitorKeys } from './publicAccess'
import { lazy, Suspense, useState } from 'react'
import { AudioLines, BookOpen, BrainCircuit, CheckCircle2, Languages, Settings, ShieldCheck } from 'lucide-react'
import { runAnalyst, runPlanner, runResearcher } from './agents/agents'
import { writePreset } from './lib/presets'
import type { Preset } from './lib/presets'
import SetupForm from './components/SetupForm'
import { Badge, Button, Card, Spinner } from './components/ui'
import { modelInfo } from './config/models'
import { getVoiceBrokerStatus } from './voice/broker'
import { appCopy, spectatorCopy, formatAppError, UI_LANGUAGES } from './i18n'
import { formatBrl } from './services/cost'
import { useSettings } from './store'
import type {
  AppStep, CompanyBrief, InterviewConfig, InterviewPlan, ReportData, TranscriptEntry,
} from './types'

const LiveInterview = lazy(() => import('./components/LiveInterview'))
const SpectatorInterview = lazy(() => import('./components/SpectatorInterview'))
const ManualPanel = lazy(() => import('./components/ManualPanel'))
const ReportView = lazy(() => import('./components/ReportView'))
const SettingsPanel = lazy(() => import('./components/SettingsPanel'))

function LazyFallback() {
  return (
    <div className="flex items-center justify-center min-h-[40vh]">
      <Spinner className="w-10 h-10 text-emerald-500" />
    </div>
  )
}

export default function App() {
  const settings = useSettings()
  const hasVisitorKey = visitorKeys(s => Boolean(s.openai))
  const lang = settings.uiLanguage
  const t = appCopy[lang]
  const [step, setStep] = useState<AppStep>('setup')
  const [showSettings, setShowSettings] = useState(false)
  const [showManual, setShowManual] = useState(false)
  const [config, setConfig] = useState<InterviewConfig | null>(null)
  const [brief, setBrief] = useState<CompanyBrief | null>(null)
  const [plan, setPlan] = useState<InterviewPlan | null>(null)
  const [report, setReport] = useState<ReportData | null>(null)
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([])
  const [reportChars, setReportChars] = useState(0)
  const [analysisError, setAnalysisError] = useState<unknown | null>(null)
  const [loadingPhase, setLoadingPhase] = useState<'researcher' | 'planner' | 'analyst'>('researcher')
  const [errorText, setErrorText] = useState<unknown | null>(null)
  const [totalCostUsd, setTotalCostUsd] = useState(0)

  const [planSaveFailed, setPlanSaveFailed] = useState(false)
  const handleStart = async (newConfig: InterviewConfig, preset?: Preset, reuse = false) => {
    const saved = reuse ? preset?.preparation : undefined
    setPlanSaveFailed(false)
    setConfig(newConfig)
    setErrorText(null)
    setTotalCostUsd(0)
    setStep('preparing')
    try {
      setLoadingPhase('researcher')
      // Check all selected providers before paying for a brief or plan.
      const { researcher, planner, analyst, interviewer, candidate } = settings.models
      const providers = new Set((saved ? [analyst, interviewer] : [researcher, planner, analyst, interviewer]).map(ref => ref.provider))
      if (newConfig.candidateMode === 'ai') {
        providers.add('gemini')
        if (settings.candidateEngine === 'text-tts') providers.add(candidate.provider)
        else if (interviewer.provider !== 'gemini') throw new Error(spectatorCopy[lang].dualRequiresGemini)
      }
      const status = await getVoiceBrokerStatus()
      if (providers.has('openai') && !status.openai) throw new Error('MISSING_API_KEY:OpenAI')
      if (providers.has('gemini') && !status.gemini) throw new Error('MISSING_API_KEY:Gemini')
      if (providers.has('openrouter') && !settings.keys.openrouter.trim()) throw new Error('MISSING_API_KEY:OpenRouter')

      if (saved) {
        setBrief(saved.brief)
        setPlan(saved.plan)
        setStep('ready')
        return
      }
      const research = await runResearcher(newConfig, settings.models.researcher, settings.keys)
      setBrief(research.data)
      setTotalCostUsd((c) => c + research.costUsd)

      setLoadingPhase('planner')
      const planResult = await runPlanner(newConfig, research.data, settings.models.planner, settings.keys)
      setPlan(planResult.data)
      if (preset) {
        try {
          writePreset(preset, { ...preset, preparation: { brief: research.data, plan: planResult.data } })
        } catch { setPlanSaveFailed(true) }
      }
      setTotalCostUsd((c) => c + planResult.costUsd)

      setStep('ready')
    } catch (e) {
      setErrorText(e)
      setStep('setup')
    }
  }

  const handleInterviewFinish = async (finalTranscript: TranscriptEntry[], voiceCostUsd: number) => {
    setTranscript(finalTranscript)
    setTotalCostUsd((c) => c + voiceCostUsd)
    await analyze(finalTranscript)
  }

  // Geração do relatório isolada para poder ser re-tentada sem perder a entrevista.
  const analyze = async (finalTranscript: TranscriptEntry[], context = config, script = plan) => {
    setReportChars(0)
    setStep('analyzing')
    setAnalysisError(null)
    setLoadingPhase('analyst')
    try {
      if (!context) throw new Error('SESSION_STATE_LOST')
      const text = finalTranscript
        .map((entry) => `${entry.role === 'candidate' ? t.transcriptRoles.candidate : t.transcriptRoles.interviewer}: ${entry.text}`)
        .join('\n')
      const analysis = await runAnalyst(context, script, text, settings.models.analyst, settings.keys, setReportChars)
      setReport(analysis.data)
      setTotalCostUsd((c) => c + analysis.costUsd)
      setStep('report')
    } catch (e) {
      // NÃO descarta a entrevista: mantém a transcrição e permite re-tentar.
      setAnalysisError(e)
    }
  }

  const copyTranscript = () => {
    const text = transcript
      .map((entry) => `${entry.role === 'candidate' ? t.transcriptRoles.you : t.transcriptRoles.interviewer}: ${entry.text}`)
      .join('\n')
    void navigator.clipboard?.writeText(text)
  }

  const handleRestart = () => {
    setStep('setup')
    setBrief(null)
    setPlan(null)
    setReport(null)
    setTranscript([])
    setTotalCostUsd(0)
    setErrorText(null)
    setAnalysisError(null)
  }

  return (
    <div data-stage={step} className={`min-h-screen flex flex-col ${step === 'interview' ? 'studio' : 'dashboard'}`}>
      <header className="sticky top-0 z-40 bg-slate-950/80 backdrop-blur-md border-b border-slate-800/60 no-print">
        <div className="container mx-auto px-4 md:px-6 py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-y-2">
          <div className="flex w-full sm:w-auto items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-600/20 border border-emerald-500/30">
              <AudioLines className="brand-wave" />
            </div>
            <div>
              <h1 className="font-bold leading-tight">Personal Interviewer <span className="text-emerald-400">Pro</span></h1>
              <p className="text-[11px] text-slate-500 leading-tight">{t.headerSubtitle}</p>
            </div>
          </div>
          <div className="flex w-full sm:w-auto items-center justify-between sm:justify-end gap-2 sm:gap-3">
            <Badge tone="slate">{t.steps[step]}</Badge>
            <div className="flex items-center gap-1 rounded-xl bg-slate-900 border border-slate-800 px-1.5 py-1" title={t.languageButton}>
              <Languages className="w-4 h-4 text-slate-400" />
              {UI_LANGUAGES.map((item) => (
                <button
                  key={item.id}
                  aria-pressed={lang === item.id}
                  type="button"
                  onClick={() => settings.setUiLanguage(item.id)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                    lang === item.id ? 'bg-emerald-300 text-slate-950' : 'text-slate-400 hover:text-slate-200'
                  }`}
                  aria-label={`${t.languageButton}: ${item.label}`}
                >
                  {item.short}
                </button>
              ))}
            </div>
            <button
              onClick={() => setShowManual(true)}
              className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 hover:border-emerald-500/60 hover:text-emerald-300 text-slate-300 transition-colors"
              title={t.openManual}
            >
              <BookOpen className="w-5 h-5" />
            </button>
            <button
              onClick={() => setShowSettings(true)}
              className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 hover:border-slate-600 text-slate-300 transition-colors"
              title={t.openSettings}
            >
              <Settings className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 container mx-auto px-4 md:px-6 py-8">
        {errorText !== null && step === 'setup' && (
          <div className="max-w-4xl mx-auto mb-6">
            <Card className="p-4 border-red-500/40 bg-red-950/30 text-sm text-red-300">
              {formatAppError(errorText, lang, t.errors.preparing)}
            </Card>
          </div>
        )}

        {publicAccess && step === 'setup' && (
          <div className="workspace mb-6">
            <a className="inline-block mb-3 text-sm text-emerald-300 hover:underline" href="/projetos/personal-interviewer/">
              {lang === 'pt-BR' ? '← Portfólio de Kleber Abreu' : '← Kleber Abreu’s portfolio'}
            </a>
            <aside aria-labelledby="key-privacy" className="flex flex-wrap items-center gap-4 rounded-2xl border border-emerald-500/40 bg-slate-900/95 p-5 text-sm">
              <div className="flex-1 min-w-[min(100%,24rem)]">
                <h2 id="key-privacy" className="flex items-center gap-2 text-lg font-semibold text-emerald-300">
                  <ShieldCheck aria-hidden="true" className="size-6 shrink-0" />
                  {lang === 'pt-BR' ? 'O site não salva suas chaves de API' : 'This site does not store your API keys'}
                </h2>
                <p className="mt-2 leading-relaxed">{lang === 'pt-BR'
                  ? 'Cada pessoa usa suas próprias chaves e paga pelo consumo na conta do provedor. As chaves ficam na memória desta aba. Recarregue a página para apagá-las.'
                  : 'Use your own keys. Your provider bills your account. Keys stay in this tab’s memory until you clear them or reload the page.'}</p>
                <p className="mt-1 leading-relaxed text-slate-400">{lang === 'pt-BR'
                  ? 'O servidor encaminha os pedidos à OpenAI e ao Google sem gravar as chaves. O navegador acessa a OpenRouter diretamente. O rascunho, o currículo e os treinos salvos permanecem no navegador.'
                  : 'The server forwards OpenAI and Google requests without saving keys. Your browser contacts OpenRouter directly. Drafts, résumés and saved practice sessions remain in the browser.'}</p>
              </div>
              <div className="w-full sm:w-auto">
                <Button className="w-full" onClick={() => setShowSettings(true)}>{lang === 'pt-BR' ? 'Configurar minhas chaves' : 'Set up my keys'}</Button>
                <p className="mt-2 text-center text-xs text-slate-300" role="status">{hasVisitorKey
                  ? (lang === 'pt-BR' ? 'Chave da OpenAI informada nesta aba' : 'OpenAI key entered in this tab')
                  : (lang === 'pt-BR' ? 'O treino padrão usa a OpenAI' : 'Default practice uses OpenAI')}</p>
              </div>
            </aside>
          </div>
        )}
        {step === 'setup' && <SetupForm onStart={handleStart} onImport={(context, entries) => {
          setConfig(context)
          setPlan(null)
          setTranscript(entries)
          setTotalCostUsd(0)
          void analyze(entries, context, null)
        }} />}

        {step === 'preparing' && (
          <div className="flex flex-col items-center justify-center min-h-[55vh] gap-5">
            <Spinner className="w-14 h-14 text-emerald-500" />
            <h2 className="text-lg font-semibold text-slate-200 animate-pulse">{t.loading[loadingPhase]}</h2>
            <p className="text-xs text-slate-500">
              {t.loading.accumulatedCost} {formatBrl(totalCostUsd, settings.usdToBrl)} {t.loading.estimated}
            </p>
          </div>
        )}

        {step === 'analyzing' && !analysisError && (
          <div className="flex flex-col items-center justify-center min-h-[55vh] gap-5">
            <Spinner className="w-14 h-14 text-emerald-500" />
            <h2 className="text-lg font-semibold text-slate-200 animate-pulse">{t.loading[loadingPhase]}</h2>
            <p className="text-sm text-slate-300">{reportChars
              ? reportChars.toLocaleString(lang) + (lang === 'pt-BR' ? ' caracteres recebidos' : ' characters received')
              : lang === 'pt-BR' ? 'Relatórios detalhados podem levar alguns minutos. Mantenha esta aba aberta.' : 'Detailed reports may take a few minutes. Keep this tab open.'}</p>
            <Button variant="secondary" onClick={copyTranscript}>{t.errors.copyTranscript}</Button>
            <p className="text-xs text-slate-500">
              {t.loading.accumulatedCost} {formatBrl(totalCostUsd, settings.usdToBrl)} {t.loading.estimated}
            </p>
          </div>
        )}

        {step === 'analyzing' && analysisError !== null && (
          <div className="max-w-xl mx-auto py-12 text-center space-y-6">
            <div className="bg-amber-500/15 border border-amber-500/30 w-16 h-16 rounded-full flex items-center justify-center mx-auto">
              <BrainCircuit className="w-8 h-8 text-amber-400" />
            </div>
            <div>
              <h2 className="text-2xl font-bold">{t.errors.reportFailedTitle}</h2>
              <p className="text-slate-400 mt-2 text-sm">
                {t.errors.reportFailedBody} ({transcript.length})
              </p>
            </div>
            <Card className="p-4 border-amber-500/30 bg-amber-950/20 text-left text-xs text-amber-200/90 break-words">
              {formatAppError(analysisError, lang, t.errors.analyzing)}
            </Card>
            <div className="flex flex-wrap gap-3 justify-center">
              <p className="w-full text-sm text-slate-300">{lang === 'pt-BR'
                ? 'Você pode trocar o analista nas configurações antes de tentar novamente. Uma nova solicitação pode consumir créditos. Antes de sair, copie a conversa para gerar o relatório pela tela inicial.'
                : 'You can change the analyst in Settings before retrying. Another request may use credits. Copy the conversation before leaving to generate a report from the home screen.'}</p>
              <Button onClick={() => void analyze(transcript)}>{t.errors.retryReport}</Button>
              <Button variant="secondary" onClick={copyTranscript}>{t.errors.copyTranscript}</Button>
              <Button variant="ghost" onClick={handleRestart}>{t.errors.backStart}</Button>
            </div>
          </div>
        )}

        {step === 'ready' && config && brief && plan && (
          <div className="max-w-2xl mx-auto text-center space-y-7 py-10">
            <div className="bg-emerald-500/15 border border-emerald-500/30 w-20 h-20 rounded-full flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-10 h-10 text-emerald-400" />
            </div>
            <div>
              <h2 className="text-3xl font-bold">{t.ready.title}</h2>
              <p className="text-slate-400 mt-2">
                {t.ready.company} <strong className="text-slate-200">{brief.company_identification?.company_name || t.ready.inferredCompany}</strong>
                <br />
                {t.ready.planLevel} <strong className="text-emerald-400 capitalize">{plan.metadata?.seniority_inferred?.level || t.ready.defaultLevel}</strong>
                {' · '}{config.duration} min{' · '}
                {config.interviewLanguage === 'en-US' ? `🇺🇸 ${t.ready.english}` : `🇧🇷 ${t.ready.portuguese}`}
              </p>
            </div>
            <Card className="p-5 text-left text-sm space-y-1.5">
              <p className="text-slate-300"><strong>{t.ready.tone}:</strong> {brief.interview_style_profile?.tone || t.ready.neutral}</p>
              <p className="text-slate-300"><strong>{t.ready.strictness}:</strong> {brief.interview_style_profile?.strictness_level ?? '?'}/5</p>
              <p className="text-slate-300"><strong>{t.ready.voice}:</strong> {config.voiceName} · <strong>{t.ready.engine}:</strong> {modelInfo(settings.models.interviewer)?.label}</p>
              {config.candidateMode === 'ai' && (
                <p className="text-emerald-300">
                  <strong>{t.ready.spectator}:</strong> {settings.candidateEngine === 'gemini-live'
                    ? t.ready.dualLive
                    : settings.models.candidate.model.split('/').pop()}
                </p>
              )}
              <p className="text-slate-300"><strong>{t.ready.blocks}:</strong> {plan.interview_plan.blocks.length}</p>
              <p className="text-xs text-slate-500 pt-1">{t.ready.prepCost} {formatBrl(totalCostUsd, settings.usdToBrl)} {t.loading.estimated}</p>
            </Card>
            {planSaveFailed && <p role="alert" className="text-amber-300">{lang === 'pt-BR'
              ? 'Você pode começar, mas o roteiro não foi salvo. Confira o espaço do navegador e se a configuração mudou em outra aba.'
              : 'You can start, but the plan was not saved. Check browser storage and changes in other tabs.'}</p>}
            <Button onClick={() => setStep('interview')} className="px-10 py-4 text-lg rounded-full">
              {t.ready.start}
            </Button>
          </div>
        )}

        {step === 'interview' && config && brief && plan && (
          <Suspense fallback={<LazyFallback />}>
            {config.candidateMode === 'ai' ? (
              <SpectatorInterview
                config={config}
                brief={brief}
                plan={plan}
                previousCostUsd={totalCostUsd}
                onFinish={(entries, cost) => void handleInterviewFinish(entries, cost)}
              />
            ) : (
              <LiveInterview
                config={config}
                brief={brief}
                plan={plan}
                previousCostUsd={totalCostUsd}
                onFinish={(entries, cost) => void handleInterviewFinish(entries, cost)}
              />
            )}
          </Suspense>
        )}

        {step === 'report' && report && (
          <Suspense fallback={<LazyFallback />}>
            <ReportView
              data={report}
              transcript={transcript}
              totalCostUsd={totalCostUsd}
              candidateLabel={config?.candidateMode === 'ai' ? t.transcriptRoles.candidate : undefined}
              onRestart={handleRestart}
            />
          </Suspense>
        )}
      </main>

      {showManual && (
        <Suspense fallback={null}>
          <ManualPanel onClose={() => setShowManual(false)} />
        </Suspense>
      )}
      {showSettings && (
        <Suspense fallback={null}>
          <SettingsPanel onClose={() => setShowSettings(false)} />
        </Suspense>
      )}
    </div>
  )
}
