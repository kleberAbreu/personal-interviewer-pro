import { afterEach, describe, expect, it, vi } from 'vitest'
import { createVisitorBroker } from './visitorBroker'

const origin = 'https://www.kleberabreu.com.br'
const transport = globalThis.fetch
const server = createVisitorBroker()
const first = 'visitor-one-test-only-12345'
const second = 'visitor-two-test-only-67890'

async function post(path: string, key = '', site = origin, data?: object) {
  const address = server.address()
  if (!address || typeof address === 'string') throw Error('Missing test listener')
  return transport('http://127.0.0.1:' + address.port + path, {
    method: 'POST', headers: { origin: site, 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    body: JSON.stringify(data ?? { model: 'gpt-6.2-sol', messages: [{ role: 'user', content: 'sample' }], max_tokens: 100 }),
  })
}

afterEach(() => {
  server.close()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('public visitor isolation', () => {
  it('accepts accented speech at the character limit and still rejects longer text', async () => {
    const provider = vi.fn(async () => Response.json({
      candidates: [{ content: { parts: [{ inlineData: { data: 'AQI=' } }] } }],
    }))
    vi.stubGlobal('fetch', provider)
    server.listen(0, '127.0.0.1')
    await new Promise(resolve => server.once('listening', resolve))
    const data = { model: 'gemini-3.8-flash-lite-tts', voiceName: 'Puck', text: 'ação'.repeat(2000) }
    const send = () => post('/api/voice/gemini/tts', first, origin, data)
    expect((await send()).status).toBe(200)
    data.text += '!'
    expect((await send()).status).toBe(400)
    expect(provider).toHaveBeenCalledOnce()
  })

  it('rejects every unkeyed action even with owner environment variables, and exposes no credential management', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'private-test-value')
    vi.stubEnv('GEMINI_API_KEY', 'private-test-value')
    const provider = vi.fn()
    vi.stubGlobal('fetch', provider)
    server.listen(0, '127.0.0.1')
    await new Promise(resolve => server.once('listening', resolve))
    for (const path of ['text/openai', 'voice/openai/client-secret', 'voice/gemini/token', 'voice/gemini/tts']) {
      expect((await post('/api/' + path)).status).toBe(401)
    }
    expect((await post('/api/voice/credentials', first)).status).toBe(404)
    expect((await post('/api/text/openai', first, 'https://example.org')).status).toBe(403)
    expect(provider).not.toHaveBeenCalled()
  })

  it('uses only the individual request key, never returns it and never retains it for a later caller', async () => {
    const seen: string[] = []
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      seen.push(new Headers(init.headers).get('authorization') ?? '')
      return Response.json({ choices: [{ finish_reason: 'stop', message: { content: 'ok' } }] })
    })
    server.listen(0, '127.0.0.1')
    await new Promise(resolve => server.once('listening', resolve))
    const results = await Promise.all([first, second].map(key => post('/api/text/openai', key)))
    for (const response of results) {
      expect(response.status).toBe(200)
      expect(response.headers.get('cache-control')).toBe('no-store')
      expect(await response.text()).not.toContain('visitor-')
    }
    expect(seen.sort()).toEqual(['Bearer ' + first, 'Bearer ' + second])
    expect((await post('/api/text/openai')).status).toBe(401)
  })
})
