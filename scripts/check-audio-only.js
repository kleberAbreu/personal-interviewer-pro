// Playwright run-code callback. Use a fresh browser on the local Vite app.
// Mock both transports and all API calls. No microphone or credentials needed.
async (page) => {
  const origin = new URL(page.url()).origin
  if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) throw Error('Use local Vite')
  const question = 'Which metric would change your decision about this credit policy?'
  const answer = 'I would compare losses and conversion against the control group.'
  const report = {
    meta: { role_title: 'Credit Manager', seniority_expected: { level: 'Senior' }, evidence_status: 'sufficient' },
    executive_summary: {
      overall_weighted_score_1_to_5: 4, summary_text: 'Clear reasoning. Quantify the decision threshold.',
      top_strengths: [{ title: 'Comparison', why_it_matters: answer }],
      top_gaps: [{ title: 'Decision rule', impact: 'Specify a threshold.' }],
    },
    competency_breakdown: ['Communication', 'Technical depth', 'Structure'].map(competency => ({
      competency, score_1_to_5: 4, what_went_well: [], what_to_improve: [],
    })),
    key_moments: [], question_level_feedback: [], two_week_training_plan: { weekly_goals: [] },
  }
  const responses = [
    { company_brief: {}, interview_style_profile: {} },
    { interview_plan: { blocks: [{ name: question, questions: [{ primary_question: question }] }] } },
    report,
  ]
  let calls = 0
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/api/voice/status') return route.fulfill({ json: { openai: true, gemini: true } })
    if (url.pathname === '/api/text/openai') {
      if (calls === 2 && ![question, answer].every(line => route.request().postData().includes(line))) return route.abort()
      const content = JSON.stringify(responses[calls++])
      return route.fulfill({ json: { choices: [{ message: { content } }] } })
    }
    if (url.pathname.startsWith('/api/')) return route.abort()
    if (/\/voice\/(index|spectator)\.ts$/.test(url.pathname)) {
      return route.fulfill({ contentType: 'application/javascript', body: `
        const session = { stop(){}, setPaused(){}, setMuted(){} }
        export async function startVoiceSession(ref,opts,cb) {
          cb.onOpen()
          cb.onTurnPhase("speaking")
          cb.onTranscript('interviewer', ${JSON.stringify(question)})
          return {...session,
            stop(){cb.onTranscript('candidate', ${JSON.stringify(answer)})},
            interruptInterviewer(){cb.onTurnPhase("listening")},
            submitAnswer(){if(opts.turnMode!=="manual")throw Error("wrong mode");cb.onTurnPhase("waiting");return true}
          }
        }
        export async function startSpectatorSession(opts,cb) {
          cb.onPhase('interviewer-speaking')
          cb.onTranscript({role:'interviewer',text:${JSON.stringify(question)},at:Date.now()})
          return {...session, stop(){cb.onTranscript({role:'candidate',text:${JSON.stringify(answer)},at:Date.now()})}}
        }` })
    }
    return route.continue()
  })
  const button = name => page.getByRole('button', { name }).click()
  const check = async () => {
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error('Horizontal overflow')
    if (await page.evaluate(() => getComputedStyle(document.body).colorScheme !== 'dark')) throw Error('Expected dark theme')
    const html = await page.locator('main').innerHTML()
    if (html.includes(question) || html.includes(answer)) throw Error('Transcript leaked before report')
  }
  for (const spectator of [false, true]) {
    calls = 0
    await page.reload()
    await page.getByRole('textbox', { name: /Job description/ }).fill('Manage credit risk and monitor lending policy experiments.')
    await page.getByRole('textbox', { name: /Your resume/ }).fill('Fictional analyst with experience designing credit strategies and tracking portfolio performance across multiple product lines.')
    await button(spectator ? /AI candidate \(spectator/ : /Me, by voice/)
    if (!spectator) {
      await button('When the interviewer responds')
      await page.getByRole('option', { name: 'Only when I confirm' }).click()
      await page.reload()
      if (!await page.getByRole('button', { name: 'When the interviewer responds' }).getByText('Only when I confirm').count()) throw Error('Manual selection lost')
    }
    await check()
    await button(/Prepare interview/)
    await page.getByText('Start interview', { exact: true }).waitFor()
    await check()
    await button(/Start interview/)
    await page.getByRole('button', { name: 'Pause' }).waitFor()
    await check()
    // A language change must preserve the session and its single transcript pair.
    const languages = page.locator('header button[aria-pressed]')
    await languages.nth(1).click()
    if (!spectator) {
      await button('Quero falar')
      await page.getByText('Sua vez de falar', { exact: true }).waitFor()
      await check()
      await button('Concluí minha resposta')
      await page.getByText('Aguardando a entrevistadora', { exact: true }).waitFor()
    }

    await check()
    await languages.first().click()
    await button('Pause')
    await check()
    await button('Resume')
    await check()
    await button(spectator ? /Finish and generate/ : /End interview/)
    await page.getByRole('button', { name: /Full transcript/ }).waitFor()
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error('Report overflow')
    await button(/Full transcript/)
    await page.getByText(question, { exact: false }).waitFor()
    if (calls !== 3) throw Error('Unexpected number of text requests')
  }
  return 'Human and spectator sessions preserved the final answer and stayed audio-only.'
}
