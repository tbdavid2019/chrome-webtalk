import assert from 'node:assert/strict'
import test from 'node:test'
import { configurePlatform, getPlatform, type PlatformAdapter, type PlatformStorage } from '../platform/index.ts'
import { loadAiApiConfig, requestAiCompletion, testAiConnection } from './aiClient.ts'

const makePlatform = (storedSettings: unknown = null): PlatformAdapter => {
  const storage: PlatformStorage = {
    async get<T>() {
      return storedSettings as T | null
    },
    async getAll() {
      return {}
    },
    async set() {},
    async remove() {},
    async clear() {},
    watch() {
      return () => undefined
    }
  }
  return {
    storage,
    ai: {
      mode: 'direct',
      endpoint: 'https://api.groq.com/openai/v1',
      apiKey: 'free-groq-starter-key',
      model: 'test-model',
      visionModel: 'test-model'
    },
    getPageContent: () => '',
    openSettings: () => undefined,
    openHistory: () => undefined,
    pushNotification: async (message) => message.id
  }
}

test('does not apply the Groq starter key to another provider with a blank saved key', async () => {
  const originalPlatform = getPlatform()
  configurePlatform(
    makePlatform({
      provider: 'gemini',
      apiKey: '',
      apiBaseURL: 'https://generativelanguage.googleapis.com/v1beta/openai',
      apiModelName: 'gemini-model',
      apiVisionModelName: 'gemini-model'
    })
  )

  try {
    const config = await loadAiApiConfig()
    assert.equal(config.apiKey, '')
    assert.equal(config.baseURL, 'https://generativelanguage.googleapis.com/v1beta/openai')
  } finally {
    configurePlatform(originalPlatform)
  }
})

test('tests the selected provider with a capped prompt and selected credentials', async () => {
  const originalPlatform = getPlatform()
  const originalFetch = globalThis.fetch
  let requestUrl = ''
  let requestHeaders: HeadersInit | undefined
  let requestBody = ''
  configurePlatform(makePlatform())
  globalThis.fetch = async (input, init) => {
    requestUrl = String(input)
    requestHeaders = init?.headers
    requestBody = String(init?.body)
    return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    })
  }

  try {
    await testAiConnection({
      provider: 'gemini',
      apiKey: 'selected-provider-key',
      apiBaseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/',
      apiModelName: 'gemini-test-model',
      apiVisionModelName: 'gemini-test-model'
    })
    assert.equal(requestUrl, 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions')
    assert.equal(new Headers(requestHeaders).get('Authorization'), 'Bearer selected-provider-key')
    assert.equal(JSON.parse(requestBody).model, 'gemini-test-model')
    assert.equal(JSON.parse(requestBody).max_tokens, 128)
    assert.deepEqual(JSON.parse(requestBody).messages, [{ role: 'user', content: 'Reply with OK only.' }])
  } finally {
    globalThis.fetch = originalFetch
    configurePlatform(originalPlatform)
  }
})

test('normalizes a models URL with a trailing slash before requesting chat completions', async () => {
  const originalPlatform = getPlatform()
  const originalFetch = globalThis.fetch
  let requestUrl = ''
  configurePlatform(makePlatform())
  globalThis.fetch = async (input) => {
    requestUrl = String(input)
    return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    })
  }

  try {
    await requestAiCompletion({
      messages: [{ role: 'user', content: 'Hello' }],
      apiKey: 'test-key',
      baseURL: 'https://api.example/v1/models/',
      model: 'test-model'
    })
    assert.equal(requestUrl, 'https://api.example/v1/chat/completions')
  } finally {
    globalThis.fetch = originalFetch
    configurePlatform(originalPlatform)
  }
})

test('reports HTTP status for a non-JSON API error response', async () => {
  const originalPlatform = getPlatform()
  const originalFetch = globalThis.fetch
  configurePlatform(makePlatform())
  globalThis.fetch = async () => new Response('<html>upstream unavailable</html>', { status: 502 })

  try {
    await assert.rejects(
      requestAiCompletion({
        messages: [{ role: 'user', content: 'Hello' }],
        apiKey: 'test-key',
        baseURL: 'https://api.example/v1',
        model: 'test-model'
      }),
      /HTTP 502/
    )
  } finally {
    globalThis.fetch = originalFetch
    configurePlatform(originalPlatform)
  }
})

test('routes Groq blank-key test requests to the WebTalk AI proxy even when baseURL is provided', async () => {
  const originalPlatform = getPlatform()
  const originalFetch = globalThis.fetch
  let requestUrl = ''
  let requestHeaders: HeadersInit | undefined
  let requestBody = ''
  configurePlatform(makePlatform({ provider: 'groq', apiKey: '', apiBaseURL: 'https://api.groq.com/openai/v1' }))
  globalThis.fetch = async (input, init) => {
    requestUrl = String(input)
    requestHeaders = init?.headers
    requestBody = String(init?.body)
    return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    })
  }

  try {
    await testAiConnection({
      provider: 'groq',
      apiKey: '',
      apiBaseURL: 'https://api.groq.com/openai/v1',
      apiModelName: 'openai/gpt-oss-120b',
      apiVisionModelName: 'meta-llama/llama-4-scout-17b-16e-instruct'
    })
    assert.equal(requestUrl, 'https://webtalk.david888.com/api/webtalk/ai')
    assert.equal(new Headers(requestHeaders).has('Authorization'), false)
    assert.equal(JSON.parse(requestBody).max_tokens, 128)
  } finally {
    globalThis.fetch = originalFetch
    configurePlatform(originalPlatform)
  }
})

test('refuses to route non-Groq blank-key requests to the free WebTalk AI proxy', async () => {
  const originalPlatform = getPlatform()
  configurePlatform(
    makePlatform({
      provider: 'gemini',
      apiKey: '',
      apiBaseURL: 'https://generativelanguage.googleapis.com/v1beta/openai',
      apiModelName: 'gemini-model',
      apiVisionModelName: 'gemini-model'
    })
  )

  try {
    await assert.rejects(
      requestAiCompletion({
        provider: 'gemini',
        apiKey: '',
        messages: [{ role: 'user', content: 'Hello' }]
      }),
      /API Key/
    )
  } finally {
    configurePlatform(originalPlatform)
  }
})

test('rejects insecure non-localhost HTTP base URLs to protect API keys', async () => {
  const originalPlatform = getPlatform()
  configurePlatform(makePlatform())

  try {
    await assert.rejects(
      requestAiCompletion({
        provider: 'custom',
        apiKey: 'secret-key',
        baseURL: 'http://evil.example/v1',
        model: 'test-model',
        messages: [{ role: 'user', content: 'Hello' }]
      }),
      /HTTPS/
    )
  } finally {
    configurePlatform(originalPlatform)
  }
})

test('allows same-origin relative proxy endpoints in proxy mode', async () => {
  const originalPlatform = getPlatform()
  const originalFetch = globalThis.fetch
  let requestUrl = ''
  configurePlatform({
    ...makePlatform(),
    ai: {
      mode: 'proxy',
      endpoint: '/api/webtalk/ai',
      model: 'default',
      visionModel: 'default'
    }
  })
  globalThis.fetch = async (input) => {
    requestUrl = String(input)
    return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    })
  }

  try {
    const result = await requestAiCompletion({
      messages: [{ role: 'user', content: 'Hello' }]
    })
    assert.equal(result.content, 'OK')
    assert.match(requestUrl, /\/api\/webtalk\/ai$/)
  } finally {
    globalThis.fetch = originalFetch
    configurePlatform(originalPlatform)
  }
})

test('falls back blank vision model to text model for non-Groq providers', async () => {
  const originalPlatform = getPlatform()
  configurePlatform(
    makePlatform({
      provider: 'gemini',
      apiKey: 'gem-key',
      apiBaseURL: 'https://generativelanguage.googleapis.com/v1beta/openai',
      apiModelName: 'gemini-2.5-flash',
      apiVisionModelName: ''
    })
  )

  try {
    const config = await loadAiApiConfig()
    assert.equal(config.visionModel, 'gemini-2.5-flash')
  } finally {
    configurePlatform(originalPlatform)
  }
})
