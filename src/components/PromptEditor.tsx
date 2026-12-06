import { settingsCopy } from '../i18n'
import { useSettings } from '../store'
import { Button, Field, inputCls } from './ui'

export default function PromptEditor() {
  const { interviewerTemplate, setInterviewerTemplate, extraInstructions, setExtraInstructions, resetInterviewerTemplate, uiLanguage } = useSettings()
  const t = settingsCopy[uiLanguage]
  return (
    <div className="space-y-5">
      <Field
        label={t.promptExtraLabel}
        hint={t.promptExtraHint}
      >
        <textarea
          className={`${inputCls} h-24 resize-y`}
          value={extraInstructions}
          onChange={(e) => setExtraInstructions(e.target.value)}
          placeholder={t.promptExtraPlaceholder}
        />
      </Field>
      <Field
        label={t.promptTemplateLabel}
        hint={t.promptTemplateHint}
      >
        <textarea
          className={`${inputCls} h-80 resize-y font-mono text-xs leading-relaxed`}
          value={interviewerTemplate}
          onChange={(e) => setInterviewerTemplate(e.target.value)}
          spellCheck={false}
        />
      </Field>
      {!interviewerTemplate.includes('{{PLAN}}') && <p className="text-sm text-amber-200" role="alert">
        {uiLanguage === 'pt-BR'
          ? 'Inclua {{PLAN}} no prompt para que a entrevistadora receba o roteiro preparado.'
          : 'Include {{PLAN}} in the template so the interviewer receives the prepared plan.'}
      </p>}
      <Button variant="secondary" onClick={resetInterviewerTemplate}>
        {t.restorePrompt}
      </Button>
    </div>
  )
}
