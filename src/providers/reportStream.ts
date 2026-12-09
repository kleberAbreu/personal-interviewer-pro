import type { ChatResult } from './llm'

// OpenRouter sends SSE comments while waiting and a final usage event.
// A network chunk can split a UTF-8 character, a line or an entire event.
export async function readReportStream(res: Response, progress: (chars: number) => void): Promise<ChatResult> {
  const reader = res.body?.pipeThrough(new TextDecoderStream()).getReader()
  if (!reader) throw new Error('REPORT_INTERRUPTED')
  let pending = '', text = '', finished = false
  const usage: ChatResult['usage'] = { inputTokens: 0, outputTokens: 0 }
  function event(block: string) {
    const data = block.split(/\r?\n/).filter(line => line.startsWith('data:'))
      .map(line => line.slice(5).trimStart()).join('\n').trim()
    if (!data) return false
    if (data === '[DONE]') return true
    const chunk = JSON.parse(data)
    const choice = chunk.choices?.[0]
    if (chunk.error || choice?.error || (choice?.finish_reason && choice.finish_reason !== 'stop')) {
      throw new Error('REPORT_INTERRUPTED')
    }
    if (choice?.finish_reason === 'stop') finished = true
    if (typeof choice?.delta?.content === 'string') text += choice.delta.content
    if (chunk.usage) {
      usage.inputTokens = chunk.usage.prompt_tokens ?? usage.inputTokens
      usage.outputTokens = chunk.usage.completion_tokens ?? usage.outputTokens
      if (typeof chunk.usage.cost === 'number' && chunk.usage.cost >= 0) usage.costUsd = chunk.usage.cost
    }
    return false
  }
  try {
    let done = false
    while (!done) {
      const part = await reader.read()
      const before = text.length
      pending += part.done ? '\n\n' : part.value
      const blocks = pending.split(/\r?\n\r?\n/)
      pending = blocks.pop()!
      done = blocks.some(event) || part.done
      if (text.length !== before) progress(text.length)
    }
    if (!finished || !text.trim()) throw new Error('REPORT_INTERRUPTED')
    return { text, usage }
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') throw error
    throw new Error('REPORT_INTERRUPTED', { cause: error })
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
