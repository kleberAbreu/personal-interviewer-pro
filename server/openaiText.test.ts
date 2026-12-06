import { afterEach, expect, it, vi } from 'vitest'
import { openAiText } from './openaiText'

const body = { model: 'gpt-6.2-sol', messages: [{ role: 'user', content: 'Return JSON' }], max_tokens: 100 }
afterEach(() => { vi.unstubAllGlobals() })

it('uses server credentials, bounded output and only allowed parameters', async () => {
  const provider = vi.fn().mockResolvedValue(Response.json({
    choices: [{ finish_reason: 'stop', message: { content: '{}' } }],
    usage: { prompt_tokens: 4, completion_tokens: 2 }, internal: 'private',
  }))
  vi.stubGlobal('fetch', provider)
  const result = await openAiText('secret', { ...body, response_format: {}, tools: ['ignored'], store: true })
  const [url, init] = provider.mock.calls[0]
  expect(url).toBe('https://api.openai.com/v1/chat/completions')
  expect(init.headers.Authorization).toBe('Bearer secret')
  expect(JSON.parse(init.body)).toEqual({
    model: body.model, messages: body.messages, max_completion_tokens: 100, store: false,
    reasoning_effort: 'low', response_format: { type: 'json_object' },
  })
  expect(result.usage.completion_tokens).toBe(2)
  expect(result).not.toHaveProperty('internal')
})

it.each([{ model: 'gpt-realtime-2.1' }, { max_tokens: 24001 }, { messages: [{ role: 'tool' }] }])('rejects invalid input before billing', async patch => {
  const provider = vi.fn()
  vi.stubGlobal('fetch', provider)
  await expect(openAiText('secret', { ...body, ...patch })).rejects.toThrow()
  expect(provider).not.toHaveBeenCalled()
})

it('does not forward provider errors containing credentials', async () => {
  vi.stubGlobal('fetch', async () => new Response('secret', { status: 401 }))
  await expect(openAiText('secret', body)).rejects.toThrow(/^OpenAI HTTP 401\. Check model access, quota and API key\.$/)
})
