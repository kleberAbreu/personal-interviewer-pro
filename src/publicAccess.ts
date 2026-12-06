import { create } from 'zustand'

// Only the dedicated hosted build uses this mode. The private app keeps its broker.
export const publicAccess = import.meta.env.MODE === 'visitor'
export const visitorKeys = create(() => ({ openai: '', gemini: '' }))

export function apiPath(path: string) {
  return publicAccess ? import.meta.env.BASE_URL + path.slice(1) : path
}

export function visitorHeaders(provider: 'openai' | 'gemini'): Record<string, string> {
  if (!publicAccess) return {}
  const key = visitorKeys.getState()[provider].trim()
  if (!key) throw new Error('MISSING_API_KEY:' + (provider === 'openai' ? 'OpenAI' : 'Gemini'))
  return { Authorization: 'Bearer ' + key }
}
