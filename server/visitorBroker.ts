import { createServer } from 'node:http'
import { openAiText } from './openaiText'
import { createGeminiSpeech, createGeminiToken, createOpenAiSecret, readJson, sendJson } from './voiceBroker'

// Deliberately independent of the private broker, dotenv, files and shared sessions.
// The only credential in scope belongs to this request.
const actions = new Map<string, (key: string, data: unknown) => Promise<unknown>>([
  ['/api/text/openai', openAiText],
  ['/api/voice/openai/client-secret', (key, data) => createOpenAiSecret({ OPENAI_API_KEY: key }, data)],
  ['/api/voice/gemini/token', (key, data) => createGeminiToken({ GEMINI_API_KEY: key }, data)],
  ['/api/voice/gemini/tts', (key, data) => createGeminiSpeech({ GEMINI_API_KEY: key }, data)],
])

export function createVisitorBroker() {
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const path = req.url ?? ''
    const action = actions.get(path)
    if (!action || req.method !== 'POST') return sendJson(res, 404, { error: 'Not found' })
    if (req.headers.origin !== 'https://www.kleberabreu.com.br' ||
        (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') ||
        req.headers['content-type']?.split(';')[0] !== 'application/json') {
      return sendJson(res, 403, { error: 'Expected same-origin JSON' })
    }
    const key = /^Bearer ([A-Za-z0-9._-]{20,512})$/.exec(req.headers.authorization ?? '')?.[1]
    if (!key) return sendJson(res, 401, { error: 'Use your own provider API key.' })
    try {
      const data = await readJson(req, path === '/api/text/openai' ? 1_000_000 : 8192)
      sendJson(res, 200, await action(key, data))
    } catch {
      // Never echo provider responses, request headers, or raw exceptions on this surface.
      sendJson(res, 400, { error: 'Check your API key, credits, model access and request.' })
    }
  })
}
