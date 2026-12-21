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
  RATE_LIMIT_PER_MINUTE?: string
  RATE_LIMIT_PER_DAY?: string
  LLM_PREFER_FALLBACK?: string
}

interface WorkerExecutionContext {
  waitUntil?: (promise: Promise<unknown>) => void
}

interface UpstreamTarget {
  name: 'primary' | 'fallback'
  apiKey: string
  model: string
  baseURL: string
}

interface RateLimitBucket {
  count: number
  resetAt: number
}

interface RateLimitResult {
  allowed: boolean
  retryAfterSeconds?: number
  message?: string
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
const RATE_LIMIT_MINUTE_WINDOW_MS = 60_000
const RATE_LIMIT_DAY_WINDOW_MS = 86_400_000
const DEFAULT_RATE_LIMIT_PER_MINUTE = 10
const DEFAULT_RATE_LIMIT_PER_DAY = 50

const isRetryableUpstreamStatus = (status: number): boolean =>
  status === 402 || status === 429 || status >= 500

const resolvePositiveInt = (raw: string | undefined, fallback: number): number => {
  const parsed = Number(raw)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
}

const resolveUpstreamTargets = (env: Env, route: 'text' | 'vision'): UpstreamTarget[] => {
  const targets: UpstreamTarget[] = []

  const primaryApiKey = env.LLM_API_KEY?.trim()
  if (primaryApiKey) {
    const customBaseURL = env.LLM_BASE_URL?.trim() || ''
    const customModel = env.LLM_MODEL?.trim() || ''
    const model =
      route === 'vision'
        ? env.LLM_VISION_MODEL?.trim() || (customBaseURL ? customModel : '') || DEFAULT_VISION_MODEL
        : customModel || DEFAULT_TEXT_MODEL
    const baseURL = (
      route === 'vision'
        ? env.LLM_VISION_BASE_URL?.trim() || customBaseURL || DEFAULT_BASE_URL
        : customBaseURL || DEFAULT_BASE_URL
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

  if (env.LLM_PREFER_FALLBACK?.trim().toLowerCase() === 'true' && targets.length > 1) {
    targets.reverse()
  }

  return targets
}

// Per-isolate memory + Cloudflare Cache API hybrid rate limiter (zero external bindings).
const ipBuckets = new Map<string, RateLimitBucket>()

const getEdgeRateLimitCache = (): Cache | null => {
  try {
    const cacheStorage = (globalThis as { caches?: { default?: Cache } }).caches
    return cacheStorage?.default ?? null
  } catch {
    return null
  }
}

const makeCacheRequest = (scope: 'min' | 'day', ip: string): Request =>
  new Request(`https://rate-limit.webtalk.internal/v1/${scope}/${encodeURIComponent(ip)}`, {
    method: 'GET'
  })

const readBucket = async (
  cache: Cache | null,
  scope: 'min' | 'day',
  ip: string,
  now: number
): Promise<RateLimitBucket | null> => {
  const memKey = `${scope}:${ip}`
  const memBucket = ipBuckets.get(memKey)
  const activeMem = memBucket && memBucket.resetAt > now ? memBucket : null

  if (!cache) return activeMem

  try {
    const cached = await cache.match(makeCacheRequest(scope, ip))
    if (!cached) return activeMem
    const parsed = (await cached.json()) as Partial<RateLimitBucket>
    if (
      typeof parsed?.count === 'number' &&
      typeof parsed?.resetAt === 'number' &&
      parsed.resetAt > now
    ) {
      if (!activeMem || parsed.count > activeMem.count) {
        const synced = { count: parsed.count, resetAt: parsed.resetAt }
        ipBuckets.set(memKey, synced)
        return synced
      }
    }
  } catch {
    // Fall back to in-memory counter if Cache API fails.
  }
  return activeMem
}

const writeBucket = async (
  cache: Cache | null,
  scope: 'min' | 'day',
  ip: string,
  bucket: RateLimitBucket,
  now: number
): Promise<void> => {
  ipBuckets.set(`${scope}:${ip}`, bucket)
  if (!cache) return

  const ttlSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))
  try {
    await cache.put(
      makeCacheRequest(scope, ip),
      new Response(JSON.stringify(bucket), {
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': `public, max-age=${ttlSeconds}`
        }
      })
    )
  } catch {
    // Ignore transient Cache API write errors.
  }
}

const checkRateLimit = async (
  ip: string,
  env: Env,
  ctx?: WorkerExecutionContext
): Promise<RateLimitResult> => {
  const now = Date.now()
  if (ipBuckets.size > 2000) {
    for (const [key, bucket] of ipBuckets) {
      if (bucket.resetAt <= now) ipBuckets.delete(key)
    }
  }

  const maxPerMinute = resolvePositiveInt(env.RATE_LIMIT_PER_MINUTE, DEFAULT_RATE_LIMIT_PER_MINUTE)
  const maxPerDay = resolvePositiveInt(env.RATE_LIMIT_PER_DAY, DEFAULT_RATE_LIMIT_PER_DAY)
  const cache = getEdgeRateLimitCache()

  const [minuteBucket, dayBucket] = await Promise.all([
    readBucket(cache, 'min', ip, now),
    readBucket(cache, 'day', ip, now)
  ])

  if (minuteBucket && minuteBucket.count >= maxPerMinute) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((minuteBucket.resetAt - now) / 1000)),
      message: `Too many requests. Limit is ${maxPerMinute} requests per minute per IP.`
    }
  }

  if (dayBucket && dayBucket.count >= maxPerDay) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((dayBucket.resetAt - now) / 1000)),
      message: `Daily request limit reached. Limit is ${maxPerDay} requests per day per IP.`
    }
  }

  const nextMinute: RateLimitBucket = minuteBucket
    ? { count: minuteBucket.count + 1, resetAt: minuteBucket.resetAt }
    : { count: 1, resetAt: now + RATE_LIMIT_MINUTE_WINDOW_MS }
  const nextDay: RateLimitBucket = dayBucket
    ? { count: dayBucket.count + 1, resetAt: dayBucket.resetAt }
    : { count: 1, resetAt: now + RATE_LIMIT_DAY_WINDOW_MS }

  const writes = Promise.all([
    writeBucket(cache, 'min', ip, nextMinute, now),
    writeBucket(cache, 'day', ip, nextDay, now)
  ])
  if (ctx?.waitUntil) {
    ctx.waitUntil(writes)
  } else {
    await writes
  }

  return { allowed: true }
}

const isOriginAllowedByPattern = (pattern: string, requestOrigin: string): boolean => {
  if (pattern === '*') return true
  if (pattern === requestOrigin) return true

  let parsedOrigin: URL
  try {
    parsedOrigin = new URL(requestOrigin)
  } catch {
    return false
  }

  // Support domain wildcard patterns (`*.david888.com` or `https://*.david888.com`).
  if (pattern.startsWith('*.')) {
    const domain = pattern.slice(2).toLowerCase()
    if (!domain || parsedOrigin.protocol !== 'https:') return false
    const host = parsedOrigin.hostname.toLowerCase()
    return host === domain || host.endsWith(`.${domain}`)
  }

  const wildcardMatch = pattern.match(/^(https?):\/\/\*\.(.+)$/i)
  if (wildcardMatch) {
    const [, scheme, domain] = wildcardMatch
    const expectedProtocol = `${scheme.toLowerCase()}:`
    const normalizedDomain = domain.toLowerCase()
    if (parsedOrigin.protocol !== expectedProtocol) return false
    const host = parsedOrigin.hostname.toLowerCase()
    return host.endsWith(`.${normalizedDomain}`)
  }

  return false
}

const resolveAllowedOrigin = (request: Request, env: Env): string => {
  const requestOrigin = (request.headers.get('origin') || '').trim()
  if (!requestOrigin) return ''

  if (requestOrigin === new URL(request.url).origin) {
    return requestOrigin
  }

  const configured = (env.WEBTALK_ALLOWED_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)

  if (configured.length === 0) {
    // Allow official domain and browser extensions by default when no allowlist is configured.
    if (requestOrigin === 'https://webtalk.david888.com') return requestOrigin
    if (requestOrigin.startsWith('chrome-extension://') || requestOrigin.startsWith('moz-extension://')) {
      return requestOrigin
    }
    return ''
  }

  if (configured.some((pattern) => isOriginAllowedByPattern(pattern, requestOrigin))) {
    return requestOrigin
  }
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

const handleAiRequest = async (request: Request, env: Env, ctx?: WorkerExecutionContext): Promise<Response> => {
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
  const rateLimit = await checkRateLimit(clientIp, env, ctx)
  if (!rateLimit.allowed) {
    return jsonError(429, 'RATE_LIMITED', rateLimit.message || 'Too many requests.', {
      ...corsHeaders,
      ...(rateLimit.retryAfterSeconds ? { 'Retry-After': String(rateLimit.retryAfterSeconds) } : {})
    })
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
  async fetch(request: Request, env: Env, ctx?: WorkerExecutionContext): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname === '/api/webtalk/ai') {
      return handleAiRequest(request, env, ctx)
    }

    const response = await env.ASSETS.fetch(request)
    return rewriteGuideOrigin(request, response)
  }
}
