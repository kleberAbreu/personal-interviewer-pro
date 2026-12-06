// Playwright callback for a fresh local Vite page. No provider calls or microphone.
async (page) => {
  const origin = new URL(page.url()).origin
  if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) throw Error('Use local Vite')
  let calls = 0
  const question = 'Private roadmap question'
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/api/voice/status') return route.fulfill({ json: { openai: true, gemini: true } })
    if (url.pathname === '/api/text/openai') {
      const data = calls++ % 2 === 0 ? { company_brief: {}, interview_style_profile: {} }
        : { interview_plan: { blocks: [{ name: 'Block', questions: [{ primary_question: question }] }] } }
      return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(data) } }] } })
    }
    if (url.pathname.startsWith('/api/')) return route.abort()
    return route.continue()
  })
  const click = name => page.getByRole('button', { name, exact: true }).click()
  const name = page.getByRole('textbox', { name: 'Interview name' })
  const job = page.getByRole('textbox', { name: /Job description/ })
  const extra = page.getByRole('textbox', { name: /Additional instructions/ })
  const template = page.getByRole('textbox', { name: /Full interviewer template/ })
  const prepare = async () => {
    await click('Prepare interview')
    await page.getByText('Start interview', { exact: true }).waitFor()
    if ((await page.locator('main').innerHTML()).includes(question)) throw Error('Plan leaked')
    await page.reload()
    await name.waitFor()
  }
  await page.reload()
  await job.fill('Lead the credit team and monitor portfolio quality.')
  await name.fill('Leadership')
  await page.locator('.library summary').click()
  await extra.fill('Ask about tradeoffs')
  await template.fill('Interview for leadership. {{PLAN}} {{EXTRA}}')
  await click('Save')
  await prepare()
  if (!await page.getByLabel('Reuse saved plan').isChecked()) throw Error('Missing plan')
  await prepare()
  if (calls !== 2) throw Error('Reused plan called a provider')
  await click('Save copy')
  await name.fill('Strategy')
  await page.locator('.library summary').click()
  await extra.fill('Ask about budgets')
  await template.fill('Strategy {{PLAN}}')
  await click('Update')
  await page.reload()
  await click('My interviews')
  await page.getByRole('option', { name: 'Leadership', exact: true }).click()
  await page.locator('.library summary').click()
  if (await extra.inputValue() !== 'Ask about tradeoffs' || !(await template.inputValue()).includes('leadership')) throw Error('Prompts lost')
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw Error('Overflow')
  await page.getByLabel('Reuse saved plan').uncheck()
  await prepare()
  if (calls !== 4) throw Error('Fresh preparation did not run')
  page.once('dialog', dialog => dialog.accept())
  await click('Delete interview')
  await page.reload()
  await click('My interviews')
  await page.getByRole('option', { name: 'Strategy' }).waitFor()
  if (await page.getByRole('option', { name: 'Leadership' }).count()) throw Error('Delete failed')
}
