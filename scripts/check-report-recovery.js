// Playwright CLI callback for a fresh local English app. Synthetic requests only.
async (page) => {
  const origin = new URL(page.url()).origin
  if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) throw Error('Use a local build')
  const answer = 'Our conversion rate rose by 2.345678 percentage points over the control group.'
  const transcript = 'Interviewer: How did you measure the outcome?\nYou: ' + answer +
    '\nInterviewer: How long did it take?\nYou: A month.\nInterviewer: Why?\nYou: We needed enough samples.'
  const report = {
    meta: { role_title: 'Analyst', seniority_expected: { level: 'Senior' }, evidence_status: 'sufficient' },
    executive_summary: {
      overall_weighted_score_1_to_5: 4, summary_text: 'Measurable results',
      top_strengths: [{ title: 'Measurement', why_it_matters: 'Impact', evidence_quote: answer }],
      top_gaps: [],
    },
    competency_breakdown: [], key_moments: [],
    question_level_feedback: [{ question_summary: 'Why?', issues_detected: ['Missing detail'], example_improved_answer: 'I calculated the sample size.' }],
    two_week_training_plan: { weekly_goals: [] },
  }
  let requests = 0
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    if (url.pathname !== '/api/text/openai' || !route.request().postData().includes(answer)) return route.abort()
    const data = ++requests === 1 ? { ...report, key_moments: [null] } : report
    return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(data) } }] } })
  })
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
  await page.reload()
  const click = name => page.getByRole('button', { name }).click()
  await page.getByText('Generate a report from a transcript', { exact: true }).click()
  await page.getByRole('textbox', { name: 'Copied transcript' }).fill(transcript)
  await click('Generate report only')
  await page.getByText('Report generation failed', { exact: true }).waitFor()
  await click('Copy transcript')
  await page.getByText(/Could not copy/).waitFor()
  const downloading = page.waitForEvent('download')
  await click('Download .txt')
  const download = await downloading
  if (download.suggestedFilename() !== 'transcript.txt' || await download.failure()) throw Error('Export failed')
  await click('Try generating the report again')
  await page.getByText('Measurable results').waitFor()
  if (requests !== 2 || !await page.getByText(answer, { exact: false }).isVisible()) throw Error('Evidence changed')
  const details = page.getByText(/I calculated the sample size/)
  if (await details.isVisible()) throw Error('Expected collapsed feedback')
  await click(/Full transcript/)
  const privateTurn = page.getByText(/We needed enough samples/)
  await privateTurn.waitFor()
  await page.emulateMedia({ media: 'print' })
  if (!await details.isVisible() || await privateTurn.isVisible()) throw Error('Incorrect print contents')
  await page.emulateMedia({ media: 'screen' })
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error('Report overflow')
  return { requests, export: download.suggestedFilename(), print: 'all question details, no transcript' }
}
