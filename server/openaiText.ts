import { CATALOG } from '../src/config/models'

const models = new Set(CATALOG.filter(m => m.provider === 'openai' && !m.voice).map(m => m.id))

export async function openAiText(key: string | undefined, value: unknown) {
  if (!key) throw new Error('OpenAI is not configured. Add an API key in Settings.')
  const body = value as Record<string, unknown>
  const model = body?.model
  const limit = body?.max_tokens
  if (typeof model !== 'string' || !models.has(model)) throw new Error('Unsupported OpenAI text model.')
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 24000) {
    throw new Error('Invalid output token limit.')
  }
  if (!Array.isArray(body.messages) || !body.messages.length || body.messages.length > 1000) {
    throw new Error('Invalid messages.')
  }
  const messages = body.messages.map(item => {
    const { role, content } = item ?? {}
    if (!['system', 'assistant', 'user'].includes(role) || typeof content !== 'string') {
      throw new Error('Invalid text message.')
    }
    return { role, content }
  })
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(240000),
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model, messages, store: false, reasoning_effort: 'low', max_completion_tokens: limit,
      ...(body.response_format ? { response_format: { type: 'json_object' } } : {}),
    }),
  })
  if (!response.ok) throw new Error(`OpenAI HTTP ${response.status}. Check model access, quota and API key.`)
  const data = await response.json() as {
    choices?: { finish_reason?: string; message?: { content?: string } }[]
    usage?: { prompt_tokens?: number; completion_tokens?: number }
  }
  const choice = data.choices?.[0]
  const content = choice?.message?.content
  if (choice?.finish_reason !== 'stop' || typeof content !== 'string' || !content.trim()) {
    throw new Error('OpenAI returned an incomplete or empty answer.')
  }
  return {
    choices: [{ message: { content } }],
    usage: { prompt_tokens: data.usage?.prompt_tokens, completion_tokens: data.usage?.completion_tokens },
  }
}
