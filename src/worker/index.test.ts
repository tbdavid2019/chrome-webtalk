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


test('uses custom primary LLM_MODEL for vision when LLM_BASE_URL is customized without LLM_VISION_MODEL', async () => {
  const originalFetch = globalThis.fetch
  const calls: Array<{ url: string; model: string }> = []
  globalThis.fetch = async (input, init) => {
    calls.push({
      url: String(input),
      model: JSON.parse(String(init?.body)).model
    })
    return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    })
  }

  try {
    const response = await worker.fetch(
      makeAiRequest('10.0.0.7', { route: 'vision', messages: [{ role: 'user', content: 'describe' }] }),
      {
        ASSETS: makeAssets(),
        LLM_API_KEY: 'primary-key',
        LLM_BASE_URL: 'https://llm.glsoft.ai/v1',
        LLM_MODEL: 'group/lite'
      }
    )

    assert.equal(response.status, 200)
    assert.equal(calls[0].url, 'https://llm.glsoft.ai/v1/chat/completions')
    assert.equal(calls[0].model, 'group/lite')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('enforces default 10 requests per minute per IP', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    })

  try {
    for (let i = 0; i < 10; i += 1) {
      const response = await worker.fetch(
        makeAiRequest('10.0.0.8', { messages: [{ role: 'user', content: 'hi' }] }),
        { ASSETS: makeAssets(), LLM_API_KEY: 'primary-key' }
      )
      assert.equal(response.status, 200)
    }

    const blocked = await worker.fetch(
      makeAiRequest('10.0.0.8', { messages: [{ role: 'user', content: 'hi' }] }),
      { ASSETS: makeAssets(), LLM_API_KEY: 'primary-key' }
    )
    assert.equal(blocked.status, 429)
    assert.ok(Number(blocked.headers.get('Retry-After')) >= 1)
    const json = (await blocked.json()) as { error: { code: string; message: string } }
    assert.equal(json.error.code, 'RATE_LIMITED')
    assert.match(json.error.message, /10 requests per minute/i)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('enforces daily per-IP limit (50/day default) and persists across Edge Cache', async () => {
  const originalFetch = globalThis.fetch
  const originalCaches = (globalThis as { caches?: unknown }).caches
  const store = new Map<string, string>()

  const fakeCache = {
    match: async (req: Request) => {
      const raw = store.get(req.url)
      return raw ? new Response(raw, { headers: { 'Content-Type': 'application/json' } }) : undefined
    },
    put: async (req: Request, res: Response) => {
      store.set(req.url, await res.text())
    }
  }
  ;(globalThis as { caches?: unknown }).caches = { default: fakeCache }

  globalThis.fetch = async () =>
    new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    })

  try {
    const dayKey = `https://rate-limit.webtalk.internal/v1/day/${encodeURIComponent('10.0.0.9')}`
    store.set(dayKey, JSON.stringify({ count: 49, resetAt: Date.now() + 3_600_000 }))

    const allowed50th = await worker.fetch(
      makeAiRequest('10.0.0.9', { messages: [{ role: 'user', content: 'hi' }] }),
      { ASSETS: makeAssets(), LLM_API_KEY: 'primary-key' }
    )
    assert.equal(allowed50th.status, 200)

    const blocked51st = await worker.fetch(
      makeAiRequest('10.0.0.9', { messages: [{ role: 'user', content: 'hi' }] }),
      { ASSETS: makeAssets(), LLM_API_KEY: 'primary-key' }
    )
    assert.equal(blocked51st.status, 429)
    assert.ok(Number(blocked51st.headers.get('Retry-After')) >= 1)
    const json = (await blocked51st.json()) as { error: { code: string; message: string } }
    assert.equal(json.error.code, 'RATE_LIMITED')
    assert.match(json.error.message, /50 requests per day/i)
  } finally {
    globalThis.fetch = originalFetch
    if (originalCaches === undefined) {
      delete (globalThis as { caches?: unknown }).caches
    } else {
      ;(globalThis as { caches?: unknown }).caches = originalCaches
    }
  }
})

test('enforces WEBTALK_ALLOWED_ORIGINS with wildcard subdomains and explicit extension IDs', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    })

  const env = {
    ASSETS: makeAssets(),
    LLM_API_KEY: 'primary-key',
    WEBTALK_ALLOWED_ORIGINS:
      'https://david888.com,https://*.david888.com,chrome-extension://hhhdloelamldfadfobnhdhpfmbbdppdb,chrome-extension://ilgegilcecmgnomacgjiklmhfgioekof'
  }

  try {
    const allowedOrigins = [
      'https://david888.com',
      'https://wiki.david888.com',
      'https://webtalk.david888.com',
      'chrome-extension://hhhdloelamldfadfobnhdhpfmbbdppdb',
      'chrome-extension://ilgegilcecmgnomacgjiklmhfgioekof'
    ]
    for (const [idx, origin] of allowedOrigins.entries()) {
      const response = await worker.fetch(
        makeAiRequest(`10.0.1.${idx}`, { messages: [{ role: 'user', content: 'hi' }] }, origin),
        env
      )
      assert.equal(response.status, 200, `Expected ${origin} to be allowed`)
      assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin)
    }

    const blockedOrigins = [
      'http://wiki.david888.com',
      'https://evildavid888.com',
      'https://david888.com.evil.com',
      'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
    ]
    for (const [idx, origin] of blockedOrigins.entries()) {
      const response = await worker.fetch(
        makeAiRequest(`10.0.2.${idx}`, { messages: [{ role: 'user', content: 'hi' }] }, origin),
        env
      )
      assert.equal(response.status, 403, `Expected ${origin} to be blocked`)
    }
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('prioritizes fallback provider first when LLM_PREFER_FALLBACK is true and fails over to primary', async () => {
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
      return new Response(JSON.stringify({ error: { message: 'glsoft busy' } }), { status: 429 })
    }
    return new Response(JSON.stringify({ choices: [{ message: { content: 'groq backup ok' } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    })
  }

  try {
    const response = await worker.fetch(
      makeAiRequest('10.0.3.1', { messages: [{ role: 'user', content: 'hi' }] }),
      {
        ASSETS: makeAssets(),
        LLM_API_KEY: 'groq-secret-key',
        LLM_FALLBACK_API_KEY: 'glsoft-secret-key',
        LLM_FALLBACK_BASE_URL: 'https://llm.glsoft.ai/v1',
        LLM_FALLBACK_MODEL: 'group/lite',
        LLM_PREFER_FALLBACK: 'true'
      }
    )

    assert.equal(response.status, 200)
    assert.equal(calls.length, 2)
    assert.equal(calls[0].url, 'https://llm.glsoft.ai/v1/chat/completions')
    assert.equal(calls[0].auth, 'Bearer glsoft-secret-key')
    assert.equal(calls[0].model, 'group/lite')
    assert.equal(calls[1].url, 'https://api.groq.com/openai/v1/chat/completions')
    assert.equal(calls[1].auth, 'Bearer groq-secret-key')
    assert.equal(calls[1].model, 'openai/gpt-oss-120b')
  } finally {
    globalThis.fetch = originalFetch
  }
})
