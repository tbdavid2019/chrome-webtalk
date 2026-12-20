interface Env {
  ASSETS: {
    fetch: (request: Request) => Promise<Response>
  }
  LLM_API_KEY?: string
  LLM_MODEL?: string
  LLM_BASE_URL?: string
  LLM_VISION_MODEL?: string
  LLM_VISION_BASE_URL?: string
  LLM_FALLBACK_API_KEY?: string
  LLM_FALLBACK_MODEL?: string
  LLM_FALLBACK_BASE_URL?: string
  LLM_FALLBACK_VISION_MODEL?: string
  LLM_FALLBACK_VISION_BASE_URL?: string
  WEBTALK_ALLOWED_ORIGINS?: string
}

interface UpstreamTarget {
  name: 'primary' | 'fallback'
  apiKey: string
  model: string
  baseURL: string
}

const PREVIEW_ORIGIN_PLACEHOLDER = 'https://__WEBTALK_PREVIEW_ORIGIN__'
const GUIDE_PATHS = new Set(['/', '/index.html', '/en.html'])
const DEFAULT_TEXT_MODEL = 'openai/gpt-oss-120b'
const DEFAULT_VISION_MODEL = 'meta-llama/llama-4-scout-17b-16e-instruct'
const DEFAULT_BASE_URL = 'https://api.groq.com/openai/v1'
const MAX_BODY_BYTES = 500_000
const MAX_MESSAGES = 24
const MAX_TOKENS_CAP = 4096
const UPSTREAM_TIMEOUT_MS = 45_000
const UPSTREAM_FAILOVER_TIMEOUT_MS = 20_000
const RATE_LIMIT_WINDOW_MS = 60_000
const RATE_LIMIT_MAX_REQUESTS = 30

const isRetryableUpstreamStatus = (status: number): boolean =>
  status === 402 || status === 429 || status >= 500

const resolveUpstreamTargets = (env: Env, route: 'text' | 'vision'): UpstreamTarget[] => {
  const targets: UpstreamTarget[] = []

  const primaryApiKey = env.LLM_API_KEY?.trim()
  if (primaryApiKey) {
    const model =
      route === 'vision'
        ? env.LLM_VISION_MODEL?.trim() || DEFAULT_VISION_MODEL
        : env.LLM_MODEL?.trim() || DEFAULT_TEXT_MODEL
    const baseURL = (
      route === 'vision'
        ? env.LLM_VISION_BASE_URL?.trim() || env.LLM_BASE_URL?.trim() || DEFAULT_BASE_URL
        : env.LLM_BASE_URL?.trim() || DEFAULT_BASE_URL
    ).replace(/\/+$/, '')
    targets.push({ name: 'primary', apiKey: primaryApiKey, model, baseURL })
  }

  const fallbackApiKey = env.LLM_FALLBACK_API_KEY?.trim()
  if (fallbackApiKey) {
    const rawFallbackBaseURL = (
      route === 'vision'
        ? env.LLM_FALLBACK_VISION_BASE_URL?.trim() || env.LLM_FALLBACK_BASE_URL?.trim() || ''
        : env.LLM_FALLBACK_BASE_URL?.trim() || ''
    ).replace(/\/+$/, '')
    const fallbackModel = (
      route === 'vision'
        ? env.LLM_FALLBACK_VISION_MODEL?.trim() || env.LLM_FALLBACK_MODEL?.trim() || ''
        : env.LLM_FALLBACK_MODEL?.trim() || ''
    ) || (!rawFallbackBaseURL ? (route === 'vision' ? DEFAULT_VISION_MODEL : DEFAULT_TEXT_MODEL) : '')

    // Only activate a custom fallback endpoint when a matching model is explicitly configured.
    if (fallbackModel) {
      targets.push({
        name: 'fallback',
        apiKey: fallbackApiKey,
        model: fallbackModel,
        baseURL: rawFallbackBaseURL || DEFAULT_BASE_URL
      })
    }
  }

  return targets
}

// Best-effort per-isolate rate limiter (complements edge WAF / Cloudflare Rate Limiting rules).
const ipBuckets = new Map<string, { count: number; resetAt: number }>()

const checkRateLimit = (ip: string): boolean => {
  const now = Date.now()
  if (ipBuckets.size > 1000) {
    for (const [key, bucket] of ipBuckets) {
      if (bucket.resetAt <= now) ipBuckets.delete(key)
    }
  }
  const existing = ipBuckets.get(ip)
  if (!existing || existing.resetAt <= now) {
    ipBuckets.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS })
    return true
  }
  if (existing.count >= RATE_LIMIT_MAX_REQUESTS) return false
  existing.count += 1
  return true
}

const resolveAllowedOrigin = (request: Request, env: Env): string => {
  const requestOrigin = (request.headers.get('origin') || '').trim()
  const configured = (env.WEBTALK_ALLOWED_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)

  if (configured.length === 0) {
    // Allow same-origin requests, official domain, and browser extensions by default.
    if (!requestOrigin) return ''
    if (requestOrigin === new URL(request.url).origin) return requestOrigin
    if (requestOrigin === 'https://webtalk.david888.com') return requestOrigin
    if (requestOrigin.startsWith('chrome-extension://') || requestOrigin.startsWith('moz-extension://')) {
      return requestOrigin
    }
    return ''
  }

  if (configured.includes('*')) return requestOrigin || '*'
  if (requestOrigin && configured.includes(requestOrigin)) return requestOrigin
  return ''
}

const makeCorsHeaders = (allowedOrigin: string): Record<string, string> => ({
  ...(allowedOrigin ? { 'Access-Control-Allow-Origin': allowedOrigin } : {}),
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin'
})

const jsonError = (
  status: number,
  code: string,
  message: string,
  headers: Record<string, string>
): Response =>
  new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' }
  })

const isValidMessages = (messages: unknown): messages is Array<Record<string, unknown>> =>
  Array.isArray(messages) &&
  messages.length > 0 &&
  messages.length <= MAX_MESSAGES &&
  messages.every(
    (message) =>
      Boolean(message) &&
      typeof message === 'object' &&
      typeof (message as Record<string, unknown>).role === 'string' &&
      ['system', 'user', 'assistant', 'tool'].includes(String((message as Record<string, unknown>).role))
  )

const isValidTools = (tools: unknown): boolean =>
  tools === undefined ||
  (Array.isArray(tools) &&
    tools.length <= 32 &&
    tools.every(
      (tool) =>
        Boolean(tool) &&
        typeof tool === 'object' &&
        (tool as Record<string, unknown>).type === 'function' &&
        typeof (tool as { function?: { name?: unknown } }).function?.name === 'string'
    ))

const handleAiRequest = async (request: Request, env: Env): Promise<Response> => {
  const allowedOrigin = resolveAllowedOrigin(request, env)
  const corsHeaders = makeCorsHeaders(allowedOrigin)
  const hasOriginHeader = Boolean(request.headers.get('origin'))

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: allowedOrigin ? 204 : 403, headers: corsHeaders })
  }

  if (hasOriginHeader && !allowedOrigin) {
    return jsonError(403, 'ORIGIN_NOT_ALLOWED', 'This website is not allowed to use WebTalk AI.', corsHeaders)
  }

  if (request.method !== 'POST') {
    return jsonError(405, 'METHOD_NOT_ALLOWED', 'Only POST is supported.', corsHeaders)
  }

  const clientIp = request.headers.get('cf-connecting-ip') || 'unknown'
  if (!checkRateLimit(clientIp)) {
    return jsonError(429, 'RATE_LIMITED', 'Too many requests. Please wait a minute and try again.', corsHeaders)
  }

  const contentLength = Number(request.headers.get('content-length') || 0)
  if (contentLength > MAX_BODY_BYTES) {
    return jsonError(413, 'PAYLOAD_TOO_LARGE', 'The AI request is too large.', corsHeaders)
  }

  let rawBody: string
  try {
    rawBody = await request.text()
  } catch {
    return jsonError(400, 'INVALID_BODY', 'Failed to read request body.', corsHeaders)
  }

  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return jsonError(413, 'PAYLOAD_TOO_LARGE', 'The AI request is too large.', corsHeaders)
  }

  let body: Record<string, unknown>
  try {
    const parsed = JSON.parse(rawBody)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Body must be a JSON object')
    }
    body = parsed as Record<string, unknown>
  } catch {
    return jsonError(400, 'INVALID_JSON', 'Invalid JSON request body.', corsHeaders)
  }

  if (!isValidMessages(body.messages)) {
    return jsonError(422, 'INVALID_MESSAGES', 'A valid messages array (1–24 items) is required.', corsHeaders)
  }

  if (!isValidTools(body.tools)) {
    return jsonError(422, 'INVALID_TOOLS', 'Invalid tools definition.', corsHeaders)
  }

  const route = body.route === 'vision' ? 'vision' : 'text'
  // Server owns model selection to prevent arbitrary model/cost abuse on the starter proxy.
  const targets = resolveUpstreamTargets(env, route)
  if (targets.length === 0) {
    return jsonError(503, 'AI_NOT_CONFIGURED', 'The AI service is not configured on this server.', corsHeaders)
  }

  const requestedMaxTokens = typeof body.max_tokens === 'number' && Number.isFinite(body.max_tokens)
    ? Math.floor(body.max_tokens)
    : undefined
  const maxTokens =
    requestedMaxTokens && requestedMaxTokens > 0
      ? Math.min(requestedMaxTokens, MAX_TOKENS_CAP)
      : undefined
  const perAttemptTimeoutMs = targets.length > 1 ? UPSTREAM_FAILOVER_TIMEOUT_MS : UPSTREAM_TIMEOUT_MS

  let lastError: unknown = null
  for (let index = 0; index < targets.length; index += 1) {
    const target = targets[index]
    const hasNext = index < targets.length - 1
    try {
      const upstream = await fetch(`${target.baseURL}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${target.apiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: target.model,
          messages: body.messages,
          ...(maxTokens ? { max_tokens: maxTokens } : {}),
          ...(Array.isArray(body.tools) && body.tools.length
            ? { tools: body.tools, tool_choice: body.tool_choice === 'none' ? 'none' : 'auto' }
            : {})
        }),
        signal: AbortSignal.timeout(perAttemptTimeoutMs)
      })

      if (hasNext && isRetryableUpstreamStatus(upstream.status)) {
        await upstream.body?.cancel().catch(() => undefined)
        continue
      }

      const upstreamBody = await upstream.text()
      return new Response(upstreamBody, {
        status: upstream.status,
        headers: {
          ...corsHeaders,
          'Content-Type': upstream.headers.get('content-type') || 'application/json; charset=utf-8'
        }
      })
    } catch (error) {
      lastError = error
      if (hasNext) continue
    }
  }

  const isTimeout = lastError instanceof Error && lastError.name === 'TimeoutError'
  return jsonError(
    isTimeout ? 504 : 502,
    isTimeout ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_UNAVAILABLE',
    isTimeout ? 'The AI provider timed out.' : 'The AI provider is unavailable.',
    corsHeaders
  )
}

const rewriteGuideOrigin = async (request: Request, response: Response): Promise<Response> => {
  const requestUrl = new URL(request.url)
  const contentType = response.headers.get('content-type') || ''

  if (
    !response.ok ||
    !GUIDE_PATHS.has(requestUrl.pathname) ||
    !contentType.includes('text/html')
  ) {
    return response
  }

  const body = (await response.text()).replaceAll(PREVIEW_ORIGIN_PLACEHOLDER, requestUrl.origin)
  const headers = new Headers(response.headers)
  headers.delete('content-length')
  headers.delete('etag')

  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers
  })
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname === '/api/webtalk/ai') {
      return handleAiRequest(request, env)
    }

    const response = await env.ASSETS.fetch(request)
    return rewriteGuideOrigin(request, response)
  }
}
