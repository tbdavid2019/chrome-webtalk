import { FC, useEffect, useId, useState } from 'react'
import { LightbulbIcon } from 'lucide-react'
import { Input } from '@/components/ui/Input'
import { Label } from '@/components/ui/Label'
import { Button } from '@/components/ui/Button'
import { ToastImpl } from '@/domain/impls/Toast'
import { cn } from '@/utils'
import {
  FALLBACK_GROQ_API_KEY,
  FALLBACK_GROQ_BASE_URL,
  FALLBACK_GROQ_MODEL,
  FALLBACK_GROQ_VISION_MODEL
} from '@/constants/apiDefaults'
import { loadApiProviderSettings, loadApiSettings, saveApiSettings } from '@/utils/apiSettingsStorage'
import { testAiConnection } from '@/utils/aiClient'
import { API_PROVIDERS, getApiProvider, type ApiProvider } from '@/utils/apiProviders'
import { fetchApiModels, type ApiModelOption } from '@/utils/apiModels'

const DEFAULT_BASE_URL = FALLBACK_GROQ_BASE_URL
const DEFAULT_MODEL = FALLBACK_GROQ_MODEL
const DEFAULT_VISION_MODEL = FALLBACK_GROQ_VISION_MODEL

export interface ApiSettingsFormProps {
  compact?: boolean
  onSaved?: () => void
  onCancel?: () => void
}

const ApiSettingsForm: FC<ApiSettingsFormProps> = ({ compact = false, onSaved, onCancel }) => {
  const toast = ToastImpl.value
  const idPrefix = useId()
  const [provider, setProvider] = useState<ApiProvider>('groq')
  const [apiKey, setApiKey] = useState(FALLBACK_GROQ_API_KEY)
  const [apiBaseURL, setApiBaseURL] = useState(DEFAULT_BASE_URL)
  const [apiModelName, setApiModelName] = useState(DEFAULT_MODEL)
  const [apiVisionModelName, setApiVisionModelName] = useState(DEFAULT_VISION_MODEL)
  const [loading, setLoading] = useState(false)
  const [providerLoading, setProviderLoading] = useState(false)
  const [connectionStatus, setConnectionStatus] = useState('')
  const [connectionIsError, setConnectionIsError] = useState(false)
  const [models, setModels] = useState<ApiModelOption[]>([])
  const [modelsLoading, setModelsLoading] = useState(false)
  const [modelsStatus, setModelsStatus] = useState('')
  const [modelsIsError, setModelsIsError] = useState(false)
  const [savedValues, setSavedValues] = useState({
    provider: 'groq' as ApiProvider,
    apiKey: FALLBACK_GROQ_API_KEY,
    apiBaseURL: DEFAULT_BASE_URL,
    apiModelName: DEFAULT_MODEL,
    apiVisionModelName: DEFAULT_VISION_MODEL
  })

  useEffect(() => {
    let active = true
    loadApiSettings()
      .then((nextValues) => {
        if (!active) return
        setProvider(nextValues.provider)
        setApiKey(nextValues.apiKey)
        setApiBaseURL(nextValues.apiBaseURL)
        setApiModelName(nextValues.apiModelName)
        setApiVisionModelName(nextValues.apiVisionModelName)
        setSavedValues(nextValues)
      })
      .catch((error) => {
        if (!active) return
        console.error('[WebTalk] 無法載入 API 設定', error)
        setConnectionIsError(true)
        setConnectionStatus('無法載入已保存的 API 設定。')
        toast.error('載入 API 設定失敗')
      })
    return () => {
      active = false
    }
  }, [toast])

  const handleReset = () => {
    if (compact && onCancel) {
      onCancel()
      return
    }
    setProvider(savedValues.provider)
    setApiKey(savedValues.apiKey)
    setApiBaseURL(savedValues.apiBaseURL)
    setApiModelName(savedValues.apiModelName)
    setApiVisionModelName(savedValues.apiVisionModelName)
    setModels([])
    setModelsStatus('')
    setModelsIsError(false)
    setConnectionStatus('')
    setConnectionIsError(false)
  }

  const handleProviderChange = async (nextProvider: ApiProvider) => {
    setProviderLoading(true)
    setProvider(nextProvider)
    setModels([])
    setModelsStatus('')
    setModelsIsError(false)
    setConnectionStatus('')
    setConnectionIsError(false)
    try {
      const settings = await loadApiProviderSettings(nextProvider)
      setApiKey(settings.apiKey)
      setApiBaseURL(settings.apiBaseURL)
      setApiModelName(settings.apiModelName)
      setApiVisionModelName(settings.apiVisionModelName)
    } catch (error) {
      console.error('[WebTalk] 無法載入供應商設定', error)
      setApiKey('')
      setApiBaseURL(getApiProvider(nextProvider).baseURL)
      setApiModelName('')
      setApiVisionModelName('')
      setModelsIsError(true)
      setModelsStatus('無法載入此供應商的已保存設定。')
    } finally {
      setProviderLoading(false)
    }
  }

  const handleFetchModels = async () => {
    const trimmedModel = apiModelName.trim()
    const nextValues = {
      provider,
      apiKey: apiKey.trim(),
      apiBaseURL: apiBaseURL.trim(),
      apiModelName: trimmedModel,
      apiVisionModelName: apiVisionModelName.trim() || DEFAULT_VISION_MODEL
    }
    setModelsLoading(true)
    setModelsIsError(false)
    setModelsStatus('正在驗證 API Key 並取得模型…')
    try {
      const availableModels = await fetchApiModels(nextValues)
      setModels(availableModels)
      setModelsIsError(false)
      setModelsStatus(`已取得 ${availableModels.length} 個模型。`)
      if (!availableModels.some((model) => model.id === trimmedModel)) {
        setApiModelName(availableModels[0].id)
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      setModels([])
      setModelsIsError(true)
      setModelsStatus(`取得模型失敗：${detail}`)
    } finally {
      setModelsLoading(false)
    }
  }

  const handleSave = async () => {
    if (!apiKey.trim() && provider !== 'groq') {
      setConnectionIsError(true)
      setConnectionStatus('請輸入此供應商的 API Key。')
      toast.error('請輸入 API Key')
      return
    }
    if (!apiBaseURL.trim() || !apiModelName.trim()) {
      setConnectionIsError(true)
      setConnectionStatus('請填寫 API Base URL 與模型名稱。')
      toast.error('請填寫 API Base URL 與模型名稱')
      return
    }
    setLoading(true)
    setConnectionIsError(false)
    setConnectionStatus('')
    const nextValues = {
      provider,
      apiKey: apiKey.trim(),
      apiBaseURL: apiBaseURL.trim(),
      apiModelName: apiModelName.trim(),
      apiVisionModelName: apiVisionModelName.trim() || (provider === 'groq' ? '' : apiModelName.trim())
    }
    try {
      await saveApiSettings(nextValues)
      setSavedValues(nextValues)
    } catch (error) {
      console.error('[WebTalk] 無法保存 API 設定', error)
      setConnectionIsError(true)
      setConnectionStatus('設定無法保存，請檢查瀏覽器儲存空間。')
      toast.error('API 設定保存失敗')
      setLoading(false)
      return
    }

    setConnectionStatus('設定已保存，正在測試 API 連線…')
    try {
      await testAiConnection(nextValues)
      setConnectionIsError(false)
      setConnectionStatus('API 連線測試成功，設定已保存。')
      toast.success('API 連線測試成功')
      onSaved?.()
    } catch (error) {
      console.error('[WebTalk] API 連線測試失敗', error)
      const detail = error instanceof Error ? error.message : String(error)
      setConnectionIsError(true)
      setConnectionStatus(`設定已保存，但 API 測試失敗：${detail}`)
      toast.error('設定已保存，但 API 連線測試失敗')
    } finally {
      setLoading(false)
    }
  }

  const providerId = `${idPrefix}-provider`
  const keyId = `${idPrefix}-key`
  const baseUrlId = `${idPrefix}-base-url`
  const modelId = `${idPrefix}-model`
  const visionModelId = `${idPrefix}-vision-model`
  const modelListId = `${idPrefix}-model-options`

  return (
    <section
      className={cn(
        'text-card-foreground',
        compact
          ? 'w-full space-y-3 rounded-xl border border-border bg-card p-3.5 shadow-xs'
          : 'w-full max-w-[460px] space-y-5 rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-xs'
      )}
    >
      <div>
        <h2 className={cn('font-bold tracking-tight', compact ? 'text-sm' : 'text-lg')}>AI 服務設定</h2>
        {!compact && (
          <p className="mt-1 text-sm text-muted-foreground leading-relaxed">
            選擇 AI 供應商並填入 API Key；Groq 留空時會自動使用 WebTalk 免費體驗額度。
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={providerId} className="text-xs font-semibold">
          服務供應商
        </Label>
        <select
          id={providerId}
          value={provider}
          disabled={providerLoading || loading}
          onChange={(event) => void handleProviderChange(event.target.value as ApiProvider)}
          className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm text-foreground shadow-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {API_PROVIDERS.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={keyId} className="flex items-center justify-between text-xs font-semibold">
          <span>
            {getApiProvider(provider).label} API Key {provider !== 'groq' && <span className="text-destructive">*</span>}
          </span>
          {getApiProvider(provider).keyURL && (
            <a
              href={getApiProvider(provider).keyURL}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary hover:underline font-semibold"
            >
              取得 API Key
            </a>
          )}
        </Label>
        <Input
          id={keyId}
          type="password"
          value={apiKey}
          placeholder={provider === 'groq' ? '留空使用 WebTalk 免費額度，或輸入個人 Key' : `輸入 ${getApiProvider(provider).label} API Key`}
          onChange={(event) => {
            setApiKey(event.target.value)
            setModels([])
            setModelsStatus('')
            setModelsIsError(false)
          }}
        />
        {provider === 'groq' && !apiKey.trim() && (
          <p className="flex items-start gap-1.5 text-xs font-medium text-primary">
            <LightbulbIcon size={14} strokeWidth={1.8} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>目前使用 WebTalk 免費體驗額度（由 Groq 提供），無需自備 Key。</span>
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={baseUrlId} className="text-xs font-semibold">
          API Base URL
        </Label>
        <Input
          id={baseUrlId}
          value={apiBaseURL}
          placeholder={getApiProvider(provider).baseURL || 'https://your-api.example/v1'}
          onChange={(event) => {
            setApiBaseURL(event.target.value)
            setModels([])
            setModelsStatus('')
            setModelsIsError(false)
          }}
        />
        {!compact && (
          <p className="text-xs text-muted-foreground">
            預設：{getApiProvider(provider).baseURL || '請輸入 OpenAI 相容的 HTTPS API 位址'}
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor={modelId} className="text-xs font-semibold">
            文字模型
          </Label>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleFetchModels()}
            disabled={modelsLoading || providerLoading || loading}
          >
            {modelsLoading ? '讀取中…' : '取得模型'}
          </Button>
        </div>
        <Input
          id={modelId}
          list={modelListId}
          value={apiModelName}
          placeholder="從模型清單選擇，或輸入模型 ID"
          onChange={(event) => setApiModelName(event.target.value)}
        />
        <datalist id={modelListId}>
          {models.map((model) => (
            <option key={model.id} value={model.id}>
              {model.name || model.id}
            </option>
          ))}
        </datalist>
        {modelsStatus && (
          <p
            role={modelsIsError ? 'alert' : 'status'}
            aria-live="polite"
            className={cn('text-xs', modelsIsError ? 'text-destructive font-medium' : 'text-muted-foreground')}
          >
            {modelsStatus}
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={visionModelId} className="text-xs font-semibold">
          視覺模型（選填）
        </Label>
        <Input
          id={visionModelId}
          list={modelListId}
          value={apiVisionModelName}
          placeholder="留白時沿用文字模型"
          onChange={(event) => setApiVisionModelName(event.target.value)}
        />
      </div>

      <div className="flex justify-end gap-2 pt-1">
        <Button type="button" variant="secondary" size={compact ? 'sm' : 'default'} onClick={handleReset} disabled={loading || providerLoading}>
          {compact ? '取消' : '重設'}
        </Button>
        <Button type="button" size={compact ? 'sm' : 'default'} onClick={() => void handleSave()} disabled={loading || providerLoading}>
          {loading ? '測試中…' : '保存並測試'}
        </Button>
      </div>
      {connectionStatus && (
        <p
          role={connectionIsError ? 'alert' : 'status'}
          aria-live="polite"
          className={cn('text-xs leading-relaxed', connectionIsError ? 'text-destructive font-medium' : 'text-primary font-medium')}
        >
          {connectionStatus}
        </p>
      )}
    </section>
  )
}

ApiSettingsForm.displayName = 'ApiSettingsForm'

export default ApiSettingsForm
