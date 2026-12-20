import assert from 'node:assert/strict'
import test from 'node:test'
import worker from './index.ts'

const makeAssets = () => ({
  fetch: async () => new Response('ok', { status: 200 })
})

const makeAiRequest = (ip: string, body: Record<string, unknown>, origin = 'chrome-extension://hhhdloelamldfadfobnhdhpfmbbdppdb') =>
  new Request('https://webtalk.david888.com/api/webtalk/ai', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'cf-connecting-ip': ip,
      Origin: origin
    },
    body: JSON.stringify(body)
  })

test('fails over to LLM_FALLBACK_* when primary returns 429', async () => {
  const originalFetch = globalThis.fetch
  const calls: Array<{ url: string; auth: string | null; model: string }> = []
  globalThis.fetch = async (input, init) => {
    const body = JSON.parse(String(init?.body))
    calls.push({
      url: String(input),
      auth: new Headers(init?.headers).get('Authorization'),
      model: body.model
    })
    if (calls.length === 1) {
      return new Response(JSON.stringify({ error: { message: 'rate limited' } }), { status: 429 })
    }
    return new Response(JSON.stringify({ choices: [{ message: { content: 'fallback ok' } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    })
  }

  try {
    const response = await worker.fetch(
      makeAiRequest('10.0.0.1', { messages: [{ role: 'user', content: 'hi' }] }),
      {
        ASSETS: makeAssets(),
        LLM_API_KEY: 'primary-key',
        LLM_FALLBACK_API_KEY: 'fallback-key',
        LLM_FALLBACK_BASE_URL: 'https://generativelanguage.googleapis.com/v1beta/openai/',
        LLM_FALLBACK_MODEL: 'gemini-2.5-flash'
      }
    )

    assert.equal(response.status, 200)
    assert.equal(calls.length, 2)
    assert.equal(calls[0].url, 'https://api.groq.com/openai/v1/chat/completions')
    assert.equal(calls[0].auth, 'Bearer primary-key')
    assert.equal(calls[1].url, 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions')
    assert.equal(calls[1].auth, 'Bearer fallback-key')
    assert.equal(calls[1].model, 'gemini-2.5-flash')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('fails over when primary throws a network error', async () => {
  const originalFetch = globalThis.fetch
  let attempt = 0
  globalThis.fetch = async () => {
    attempt += 1
    if (attempt === 1) {
      throw new TypeError('network unreachable')
    }
    return new Response(JSON.stringify({ choices: [{ message: { content: 'recovered' } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    })
  }

  try {
    const response = await worker.fetch(
      makeAiRequest('10.0.0.2', { messages: [{ role: 'user', content: 'hi' }] }),
      {
        ASSETS: makeAssets(),
        LLM_API_KEY: 'primary-key',
        LLM_FALLBACK_API_KEY: 'fallback-key',
        LLM_FALLBACK_MODEL: 'openai/gpt-oss-120b'
      }
    )

    assert.equal(response.status, 200)
    assert.equal(attempt, 2)
    const json = (await response.json()) as { choices: Array<{ message: { content: string } }> }
    assert.equal(json.choices[0].message.content, 'recovered')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('does not fail over on client error 400 from primary', async () => {
  const originalFetch = globalThis.fetch
  let attempt = 0
  globalThis.fetch = async () => {
    attempt += 1
    return new Response(JSON.stringify({ error: { message: 'bad request' } }), { status: 400 })
  }

  try {
    const response = await worker.fetch(
      makeAiRequest('10.0.0.3', { messages: [{ role: 'user', content: 'hi' }] }),
      {
        ASSETS: makeAssets(),
        LLM_API_KEY: 'primary-key',
        LLM_FALLBACK_API_KEY: 'fallback-key',
        LLM_FALLBACK_MODEL: 'backup-model',
        LLM_FALLBACK_BASE_URL: 'https://backup.example/v1'
      }
    )

    assert.equal(response.status, 400)
    assert.equal(attempt, 1)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('ignores custom fallback base URL without an explicit fallback model', async () => {
  const originalFetch = globalThis.fetch
  let attempt = 0
  globalThis.fetch = async () => {
    attempt += 1
    return new Response(JSON.stringify({ error: { message: 'server error' } }), { status: 503 })
  }

  try {
    const response = await worker.fetch(
      makeAiRequest('10.0.0.4', { messages: [{ role: 'user', content: 'hi' }] }),
      {
        ASSETS: makeAssets(),
        LLM_API_KEY: 'primary-key',
        LLM_FALLBACK_API_KEY: 'fallback-key',
        LLM_FALLBACK_BASE_URL: 'https://backup.example/v1'
      }
    )

    assert.equal(response.status, 503)
    assert.equal(attempt, 1)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('uses fallback directly when primary LLM_API_KEY is missing', async () => {
  const originalFetch = globalThis.fetch
  let requestedModel = ''
  globalThis.fetch = async (_input, init) => {
    requestedModel = JSON.parse(String(init?.body)).model
    return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    })
  }

  try {
    const response = await worker.fetch(
      makeAiRequest('10.0.0.5', { route: 'vision', messages: [{ role: 'user', content: 'describe' }] }),
      {
        ASSETS: makeAssets(),
        LLM_FALLBACK_API_KEY: 'fallback-key',
        LLM_FALLBACK_BASE_URL: 'https://backup.example/v1',
        LLM_FALLBACK_MODEL: 'gemini-2.5-flash'
      }
    )

    assert.equal(response.status, 200)
    assert.equal(requestedModel, 'gemini-2.5-flash')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('returns 503 AI_NOT_CONFIGURED when neither primary nor fallback key is set', async () => {
  const response = await worker.fetch(
    makeAiRequest('10.0.0.6', { messages: [{ role: 'user', content: 'hi' }] }),
    { ASSETS: makeAssets() }
  )

  assert.equal(response.status, 503)
  const json = (await response.json()) as { error: { code: string } }
  assert.equal(json.error.code, 'AI_NOT_CONFIGURED')
})
