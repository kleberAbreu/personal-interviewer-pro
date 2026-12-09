import { afterEach, describe, expect, it, vi } from 'vitest'
import { chatJson } from './llm'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('OpenRouter text model compatibility', () => {
  it.each([
    'openai/gpt-5.6-sol',
    'openai/gpt-5.6-terra',
    'openai/gpt-5.6-luna',
    'anthropic/claude-opus-5',
    'anthropic/claude-opus-5',
    'anthropic/claude-sonnet-5',
  ])('sends %s through the shared structured-output path', async (model) => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: '{"ok":true}' } }],
      usage: { prompt_tokens: 10, completion_tokens: 5 },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchMock)

    await chatJson({
      ref: { provider: 'openrouter', model },
      keys: { openrouter: 'test-openrouter-key' },
      system: 'Return JSON.',
      user: 'Test request.',
      maxTokens: 1234,
    })

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    const body = JSON.parse(String(init.body)) as Record<string, unknown>
    expect(body).toMatchObject({
      model,
      max_tokens: 1234,
      response_format: { type: 'json_object' },
    })
    expect(body).not.toHaveProperty('max_completion_tokens')
  })
})

it('routes direct GPT to the broker without requiring or forwarding browser credentials', async () => {
  const request = vi.fn().mockResolvedValue(Response.json({
    choices: [{ message: { content: '{}' } }], usage: { prompt_tokens: 10, completion_tokens: 5 },
  }))
  vi.stubGlobal('fetch', request)
  const result = await chatJson({
    ref: { provider: 'openai', model: 'gpt-6.2-sol' }, keys: { openrouter: '' }, system: 'JSON', user: 'Test',
  })
  expect(request.mock.calls[0][0]).toBe('/api/text/openai')
  expect(request.mock.calls[0][1].headers).not.toHaveProperty('Authorization')
  expect(result.usage).toEqual({ inputTokens: 10, outputTokens: 5 })
})

describe('long OpenRouter reports', () => {
  const params = {
    ref: { provider: 'openrouter' as const, model: '~anthropic/claude-opus-latest' },
    keys: { openrouter: 'test' }, system: 'JSON', user: 'Synthetic example',
  }
  it('survives the old deadline, preserves split UTF-8, reports progress and collects usage', async () => {
    vi.useFakeTimers()
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms => {
      const controller = new AbortController()
      setTimeout(() => controller.abort(), ms)
      return controller.signal
    })
    try {
      const progress = vi.fn()
      const data = ': waiting\r\n\r\ndata: {"choices":[{"delta":{"content":"ação"}}]}\r\n\r\n' +
        'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n' +
        'data: {"choices":[],"usage":{"prompt_tokens":15,"completion_tokens":5,"cost":0.02}}\n\ndata: [DONE]\n\n'
      vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
        expect(JSON.parse(String(init.body)).stream).toBe(true)
        await vi.advanceTimersByTimeAsync(180000)
        expect(init.signal?.aborted).toBe(false)
        const stream = new ReadableStream({ start(controller) {
          for (const byte of new TextEncoder().encode(data)) controller.enqueue(Uint8Array.of(byte))
          controller.close()
        } })
        return new Response(stream, { headers: { 'content-type': 'text/event-stream; charset=utf-8' } })
      })
      expect(await chatJson({ ...params, onReportProgress: progress })).toEqual({
        text: 'ação', usage: { inputTokens: 15, outputTokens: 5, costUsd: 0.02 },
      })
      expect(progress).toHaveBeenCalledWith(4)
      expect(timeout).toHaveBeenCalledWith(600000)
    } finally { timeout.mockRestore(); vi.useRealTimers() }
  })
  it.each(['', 'data: {"error":{"message":"failed"}}\n\n', 'data: {"choices":[{"finish_reason":"length"}]}\n\n'])(
    'rejects partial reports without silently paying for another request (%s)', async ending => {
      const request = vi.fn(async () => new Response('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n' + ending,
        { headers: { 'content-type': 'text/event-stream' } }))
      vi.stubGlobal('fetch', request)
      await expect(chatJson({ ...params, onReportProgress: vi.fn() })).rejects.toThrow('REPORT_INTERRUPTED')
      expect(request).toHaveBeenCalledOnce()
    })
})
