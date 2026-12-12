// Accept provider wrappers such as Markdown fences. Never rewrite the contents
// of a quote or invent closing delimiters for an incomplete response.
export function extractJson<T>(raw: string): T {
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('MODEL_EMPTY_RESPONSE')
  const first = raw.indexOf('{')
  const last = raw.lastIndexOf('}')
  if (first < 0 || last <= first) throw new Error('MODEL_JSON_NOT_FOUND')
  try {
    return JSON.parse(raw.slice(first, last + 1)) as T
  } catch {
    throw new Error('MODEL_JSON_NOT_FOUND')
  }
}
