import { getPlatform } from '../platform/index.ts'
import { loadApiSettings, type ApiSettings } from './apiSettingsStorage.ts'
import type { ApiProvider } from './apiProviders.ts'
import type { AiToolDefinition } from './webmcp.ts'
import { DEFAULT_AI_PROXY_ENDPOINT } from '../constants/apiDefaults.ts'

export interface AiApiConfig {
  provider: ApiProvider
  apiKey: string
  baseURL: string
  model: string
  visionModel: string
}

export interface AiChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content:
    | string
    | null
    | Array<
        | {
            type: 'text'
            text: string
          }
        | {
            type: 'image_url'
            image_url: {
              url: string
            }
          }
      >
  tool_call_id?: string
  tool_calls?: AiToolCall[]
}

export interface AiToolCall {
  id: string
  type: 'function'
  function: {
    name: string
    arguments: string
  }
}

export interface AiCompletionResult {
  content: string
  model: string
  toolCalls: AiToolCall[]
}

const DEFAULT_TIMEOUT_MS = 45_000

export const assertSafeApiBaseUrl = (rawUrl: string, options: { allowRelative?: boolean } = {}): string => {
  const normalized = rawUrl
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/chat\/completions$/i, '')
    .replace(/\/models$/i, '')
    .replace(/\/+$/, '')

  if (options.allowRelative && normalized.startsWith('/') && !normalized.startsWith('//')) {
    const origin = globalThis.location?.origin
    if (origin && origin !== 'null') {
      const resolved = new URL(normalized, origin)
      const isLocalhost =
        resolved.hostname === 'localhost' || resolved.hostname === '127.0.0.1' || resolved.hostname === '[::1]'
      if (resolved.protocol !== 'https:' && !(resolved.protocol === 'http:' && isLocalhost)) {
        throw new Error('為了保護連線安全，AI 代理端點必須使用 HTTPS（或本機 localhost / 127.0.0.1）。')
      }
      return `${resolved.origin}${resolved.pathname}${resolved.search}`.replace(/\/+$/, '')
    }
    return normalized
  }

  let parsed: URL
  try {
    parsed = new URL(normalized)
  } catch {
    throw new Error('API Base URL 格式不正確，請輸入完整的 https:// 網址。')
  }

  const isLocalhost =
    parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '[::1]'
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocalhost)) {
    throw new Error('為了保護 API Key，API Base URL 必須使用 HTTPS（或本機 localhost / 127.0.0.1）。')
  }

  return normalized
}

export const loadAiApiConfig = async (): Promise<AiApiConfig> => {
  const platformAi = getPlatform().ai
  if (platformAi.mode === 'proxy') {
    return {
      provider: 'groq',
      apiKey: '',
      baseURL: platformAi.endpoint,
      model: platformAi.model,
      visionModel: platformAi.visionModel
    }
  }

  const settings = await loadApiSettings()
  const model = String(settings.apiModelName || platformAi.model).trim()
  const fallbackVision = settings.provider === 'groq' ? platformAi.visionModel : model

  return {
    provider: settings.provider,
    apiKey: String(settings.apiKey || '').trim(),
    baseURL: String(settings.apiBaseURL || platformAi.endpoint).trim(),
    model,
    visionModel: String(settings.apiVisionModelName || fallbackVision).trim()
  }
}

export const loadAiConfigMeta = async (): Promise<{
  provider: ApiProvider
  hasApiKey: boolean
  model: string
  visionModel: string
}> => {
  const platformAi = getPlatform().ai
  if (platformAi.getConfigMeta) {
    return platformAi.getConfigMeta()
  }
  const config = await loadAiApiConfig()
  return {
    provider: config.provider,
    hasApiKey: Boolean(config.apiKey.trim()),
    model: config.model,
    visionModel: config.visionModel
  }
}

export const requestAiCompletion = async (input: {
  messages: AiChatMessage[]
  provider?: ApiProvider
  apiKey?: string
  baseURL?: string
  model?: string
  visionModel?: string
  route?: 'text' | 'vision'
  tools?: AiToolDefinition[]
  maxTokens?: number
  signal?: AbortSignal
  timeoutMs?: number
}): Promise<AiCompletionResult> => {
  const platformAi = getPlatform().ai
  if (platformAi.complete && input.apiKey === undefined && input.baseURL === undefined && input.provider === undefined) {
    if (input.signal?.aborted) {
      throw input.signal.reason instanceof Error ? input.signal.reason : new Error('Request aborted')
    }
    const completion = platformAi.complete({
      messages: input.messages,
      route: input.route,
      tools: input.tools,
      maxTokens: input.maxTokens,
      timeoutMs: input.timeoutMs
    })
    if (!input.signal) return completion
    return new Promise<AiCompletionResult>((resolve, reject) => {
      const onAbort = () => reject(input.signal?.reason instanceof Error ? input.signal.reason : new Error('Request aborted'))
      input.signal?.addEventListener('abort', onAbort, { once: true })
      completion.then(
        (res) => {
          input.signal?.removeEventListener('abort', onAbort)
          resolve(res)
        },
        (err) => {
          input.signal?.removeEventListener('abort', onAbort)
          reject(err)
        }
      )
    })
  }

  const stored = await loadAiApiConfig()
  const provider = input.provider ?? stored.provider
  const rawApiKey = (input.apiKey ?? stored.apiKey).trim()
  const isPlatformProxy = getPlatform().ai.mode === 'proxy'
  const isStarterProxy = !isPlatformProxy && provider === 'groq' && !rawApiKey
  const isProxy = isPlatformProxy || isStarterProxy

  if (!isProxy && !rawApiKey) {
    throw new Error('請先設定此 AI 供應商的 API Key（僅 Groq 支援免 Key 免費入門額度）。')
  }

  const apiKey = isProxy ? '' : rawApiKey
  const endpoint = isStarterProxy
    ? DEFAULT_AI_PROXY_ENDPOINT
    : isPlatformProxy
      ? assertSafeApiBaseUrl(input.baseURL || stored.baseURL, { allowRelative: true })
      : `${assertSafeApiBaseUrl(input.baseURL || stored.baseURL)}/chat/completions`

  const preferredTextModel = (input.model || stored.model).trim()
  const preferredVisionModel = (input.visionModel || stored.visionModel).trim()
  const model = input.route === 'vision' ? preferredVisionModel : preferredTextModel

  const controller = new AbortController()
  const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const timeout = setTimeout(() => controller.abort(new Error('Request timed out')), timeoutMs)
  const onExternalAbort = () => controller.abort(input.signal?.reason)
  if (input.signal) {
    if (input.signal.aborted) controller.abort(input.signal.reason)
    else input.signal.addEventListener('abort', onExternalAbort, { once: true })
  }

  let response: Response
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        ...(isProxy ? {} : { Authorization: `Bearer ${apiKey}` }),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model,
        messages: input.messages,
        ...(input.maxTokens ? { max_tokens: input.maxTokens } : {}),
        ...(input.tools?.length ? { tools: input.tools, tool_choice: 'auto' } : {}),
        ...(isProxy && input.route ? { route: input.route } : {})
      }),
      signal: controller.signal
    })
  } catch (error) {
    if (controller.signal.aborted && !input.signal?.aborted) {
      throw new Error(`API 請求逾時（超過 ${Math.round(timeoutMs / 1000)} 秒）。`)
    }
    throw error
  } finally {
    clearTimeout(timeout)
    input.signal?.removeEventListener('abort', onExternalAbort)
  }

  const responseText = await response.text()
  let json: any
  try {
    json = responseText ? JSON.parse(responseText) : null
  } catch {
    const status = `HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}`
    throw new Error(response.ok ? `Invalid JSON response (${status})` : status)
  }

  if (!response.ok) {
    const errorMessage = json?.error?.message || `HTTP ${response.status}`
    throw new Error(errorMessage)
  }

  const message = json?.choices?.[0]?.message
  const rawContent = message?.content || json?.content
  const content = typeof rawContent === 'string' ? rawContent.trim() : ''
  const toolCalls = Array.isArray(message?.tool_calls) ? (message.tool_calls as AiToolCall[]) : []
  if (!content && toolCalls.length === 0) {
    const finishReason = json?.choices?.[0]?.finish_reason
    const apiError =
      json?.error?.message ||
      (finishReason ? `模型未回傳文字內容 (finish_reason: ${finishReason})` : '模型未回傳文字內容')
    throw new Error(apiError)
  }

  return { content, model: json?.model || model, toolCalls }
}

export const testAiConnection = async (settings: ApiSettings): Promise<void> => {
  const result = await requestAiCompletion({
    provider: settings.provider,
    apiKey: settings.apiKey,
    baseURL: settings.apiBaseURL,
    model: settings.apiModelName,
    visionModel: settings.apiVisionModelName,
    messages: [{ role: 'user', content: 'Reply with OK only.' }],
    // Leave enough headroom for reasoning models (e.g. gpt-oss-120b) so content is not truncated empty.
    maxTokens: 128,
    timeoutMs: 15_000
  })
  if (!result.content) throw new Error('API 回應沒有文字內容')
}
