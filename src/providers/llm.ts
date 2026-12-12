import { apiPath, visitorHeaders } from '../publicAccess'
import type { ApiKeys, ModelRef, TokenUsage } from '../types'
import { sanitizeErrorMessage } from '../lib/errors'

import { readReportStream } from './reportStream'

const OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1'
const APP_REFERER = 'https://github.com/kleberAbreu/personal-interviewer-pro'
const APP_TITLE = 'Personal Interviewer Pro'

export interface ChatParams {
  ref: ModelRef
  keys: ApiKeys
  system: string
  onReportProgress?: (chars: number) => void
  user: string
  maxTokens?: number
}

export interface ChatResult {
  text: string
  usage: TokenUsage
}

/** Turno de conversa para chatText (histórico multi-turno). */
export interface ChatTurn {
  role: 'user' | 'assistant'
  content: string
}

export interface ChatTextParams {
  signal?: AbortSignal
  ref: ModelRef
  keys: ApiKeys
  system: string
  /** Histórico completo, alternando user (entrevistador) e assistant (candidata). */
  messages: ChatTurn[]
  maxTokens?: number
}

function requireOpenRouterKey(keys: ApiKeys): string {
  if (!keys.openrouter?.trim()) {
    throw new Error('MISSING_API_KEY:OpenRouter')
  }
  return keys.openrouter.trim()
}

async function readError(res: Response): Promise<string> {
  const text = await res.text()
  try {
    const parsed = JSON.parse(text) as { error?: string | { message?: string }; message?: string }
    if (typeof parsed.error === 'string') return sanitizeErrorMessage(parsed.error)
    return sanitizeErrorMessage(parsed.error?.message ?? parsed.message ?? text.slice(0, 300))
  } catch {
    return sanitizeErrorMessage(text.slice(0, 300))
  }
}

interface CompletionBody {
  model: string
  messages: Array<{ role: string; content: string }>
  max_tokens: number
  response_format?: { type: 'json_object' }
}

async function completions(ref: ModelRef, keys: ApiKeys, body: CompletionBody, progress?: (chars: number) => void, signal?: AbortSignal): Promise<ChatResult> {
  const direct = ref.provider === 'openai'
  if (!direct && ref.provider !== 'openrouter') throw new Error('Unsupported text provider.')
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (!direct) {
    headers.Authorization = `Bearer ${requireOpenRouterKey(keys)}`
    headers['HTTP-Referer'] = APP_REFERER
    headers['X-Title'] = APP_TITLE
  }
  const stream = !direct && !!progress
  const timeout = AbortSignal.timeout(direct ? 255000 : stream ? 600000 : 120000)
  const res = await fetch(direct ? apiPath('/api/text/openai') : `${OPENROUTER_BASE_URL}/chat/completions`, {
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    method: 'POST',
    headers: direct ? { ...headers, ...visitorHeaders('openai') } : headers,
    body: JSON.stringify(stream ? { ...body, stream: true } : body),
  })

  if (!res.ok) throw new Error(`${direct ? 'OpenAI' : 'OpenRouter'} ${res.status}: ${await readError(res)}`)
  if (stream && res.headers.get('content-type')?.includes('text/event-stream')) {
    return readReportStream(res, progress)
  }
  const data = await res.json()
  if (progress && data.choices?.[0]?.finish_reason && data.choices[0].finish_reason !== 'stop') {
    throw new Error('REPORT_INTERRUPTED')
  }
  return {
    text: data?.choices?.[0]?.message?.content ?? '',
    usage: {
      ...(typeof data.usage?.cost === 'number' && data.usage.cost >= 0 ? { costUsd: data.usage.cost } : {}),
      inputTokens: data?.usage?.prompt_tokens ?? 0,
      outputTokens: data?.usage?.completion_tokens ?? 0,
    },
  }
}

export async function chatJson(p: ChatParams): Promise<ChatResult> {
  return completions(p.ref, p.keys, {
    model: p.ref.model,
    messages: [
      { role: 'system', content: p.system },
      { role: 'user', content: p.user },
    ],
    max_tokens: p.maxTokens ?? 20000,
    response_format: { type: 'json_object' },
  }, p.onReportProgress)
}

/** Chat multi-turno em texto livre (sem JSON). Usado pela IA Candidata. */
export async function chatText(p: ChatTextParams): Promise<ChatResult> {
  return completions(p.ref, p.keys, {
    model: p.ref.model,
    messages: [{ role: 'system', content: p.system }, ...p.messages],
    max_tokens: p.maxTokens ?? 2000,
  }, undefined, p.signal)
}
