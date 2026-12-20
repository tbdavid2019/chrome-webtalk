import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useSummarize } from '@/hooks/useSummarize'
import { getPlatform } from '@/platform'
import { loadApiSettings } from '@/utils/apiSettingsStorage'
import { type ApiProvider } from '@/utils/apiProviders'
import type { MobilePlacement } from '@/app/embed/options'
import { resolveEmbedPanelStyle } from '@/app/content/views/AppMain/panelStyle'
import { Markdown } from '@/components/Markdown'
import { motion } from 'framer-motion'
import { nanoid } from 'nanoid'
import { ChatMessage, SummaryHistoryEntry, HISTORY_STORAGE_KEY, HISTORY_LIMIT } from '@/types/summaryHistory'
import { useRemeshDomain, useRemeshQuery, useRemeshSend } from 'remesh-react'
import AppStatusDomain from '@/domain/AppStatus'
import { ToastImpl } from '@/domain/impls/Toast'
import {
  AlertCircleIcon,
  SettingsIcon,
  XIcon,
  CornerDownLeftIcon,
  SparklesIcon,
  ChevronDown,
  CopyIcon,
  FileTextIcon,
  HistoryIcon,
  RefreshCwIcon,
  Trash2Icon
} from 'lucide-react'
import UserInfoDomain from '@/domain/UserInfo'
import {
  blobToBase64,
  cn,
  compressImage,
  requestAiChatReply,
  requestPageSuggestions,
  resolveAppLocale,
  type PageSuggestion
} from '@/utils'
import ImageButton from '@/app/content/components/ImageButton'
import PanelModeSwitch from '@/app/content/components/PanelModeSwitch'
import MessageInput from '@/app/content/components/MessageInput'
import WebMcpToolsPanel from '@/components/WebMcpToolsPanel'
import ApiSettingsForm from '@/app/options/components/ApiSettingsForm'

type SummaryPanelProps = {
  onClose: () => void
  isEmbed?: boolean
  mobilePlacement?: MobilePlacement
  zIndex?: number
  onMouseDown?: React.MouseEventHandler<HTMLDivElement>
}

type Lang = 'zh_TW' | 'zh_CN' | 'en'

interface ChatImageAttachment {
  id: string
  name: string
  dataUrl: string
}

const SUMMARY_TEXT: Record<
  Lang,
  {
    title: string
    chatTab: string
    aiTab: string
    summarySectionTitle: string
    subtitle: string
    noContent: string
    summarize: string
    loading: string
    retry: string
    copy: string
    copied: string
    copyFail: string
    markdown: string
    clear: string
    clearConfirm: string
    history: string
    settings: string
    close: string
    noText: string
    pageFail: string
    needApiKey: string
    suggestedTitle: string
    suggestionsLoading: string
    chatPlaceholder: string
    send: string
    thinking: string
    imageReadFailed: string
    imagePreviewTitle: string
  }
> = {
  zh_TW: {
    title: 'WebTalk AI',
    chatTab: '聊天',
    aiTab: 'AI',
    summarySectionTitle: '網頁摘要',
    subtitle: '整理本頁重點並支援追問對話',
    noContent: '點擊下方按鈕以濃縮並分析此網頁重點。',
    summarize: '產生摘要',
    loading: '產生中…',
    retry: '重新產生',
    copy: '複製摘要',
    copied: '已複製摘要',
    copyFail: '複製失敗，請重試',
    markdown: '匯出 Markdown',
    clear: '清除紀錄',
    clearConfirm: '確定要清除目前的摘要與追問紀錄嗎？',
    history: '歷史紀錄',
    settings: 'AI 設定',
    close: '關閉 AI 面板',
    noText: '找不到可供摘要的網頁文字內容。',
    pageFail: '無法讀取目前網頁內容，請重新整理後再試。',
    needApiKey: '請先設定此供應商的 API Key（僅 Groq 支援免費體驗額度）。',
    suggestedTitle: '推薦問題',
    suggestionsLoading: '正在依本頁內容產生推薦問題…',
    chatPlaceholder: '針對這個網頁或摘要繼續提問…',
    send: '送出',
    thinking: '思考中…',
    imageReadFailed: '圖片處理失敗，請換一張圖片再試。',
    imagePreviewTitle: '待傳送圖片'
  },
  zh_CN: {
    title: 'WebTalk AI',
    chatTab: '聊天',
    aiTab: 'AI',
    summarySectionTitle: '网页摘要',
    subtitle: '整理本页重点并支持追问对话',
    noContent: '点击下方按钮以浓缩并分析此网页重点。',
    summarize: '生成摘要',
    loading: '生成中…',
    retry: '重新生成',
    copy: '复制摘要',
    copied: '已复制摘要',
    copyFail: '复制失败，请重试',
    markdown: '导出 Markdown',
    clear: '清除记录',
    clearConfirm: '确定要清除当前的摘要与追问记录吗？',
    history: '历史记录',
    settings: 'AI 设置',
    close: '关闭 AI 面板',
    noText: '找不到可供摘要的网页文字内容。',
    pageFail: '无法读取当前网页内容，请刷新后再试。',
    needApiKey: '请先设置此供应商的 API Key（仅 Groq 支持免费体验额度）。',
    suggestedTitle: '推荐问题',
    suggestionsLoading: '正在根据本页内容生成推荐问题…',
    chatPlaceholder: '针对这个网页或摘要继续提问…',
    send: '发送',
    thinking: '思考中…',
    imageReadFailed: '图片处理失败，请换一张图片再试。',
    imagePreviewTitle: '待发送图片'
  },
  en: {
    title: 'WebTalk AI',
    chatTab: 'Chat',
    aiTab: 'AI',
    summarySectionTitle: 'Page summary',
    subtitle: 'Key points and follow-up Q&A',
    noContent: 'Click below to summarize and analyze this page.',
    summarize: 'Summarize',
    loading: 'Summarizing…',
    retry: 'Regenerate',
    copy: 'Copy summary',
    copied: 'Summary copied',
    copyFail: 'Copy failed',
    markdown: 'Export Markdown',
    clear: 'Clear',
    clearConfirm: 'Clear the current summary and follow-up conversation?',
    history: 'History',
    settings: 'AI settings',
    close: 'Close AI panel',
    noText: 'No readable text found on this page.',
    pageFail: 'Unable to read this page. Try reloading.',
    needApiKey: 'Please configure an API key for this provider (only Groq offers the free starter quota).',
    suggestedTitle: 'Suggested prompts',
    suggestionsLoading: 'Generating suggestions for this page…',
    chatPlaceholder: 'Ask a follow-up question about this page…',
    send: 'Send',
    thinking: 'Thinking…',
    imageReadFailed: 'Failed to process the image.',
    imagePreviewTitle: 'Attached images'
  }
}

export const SummaryPanel: React.FC<SummaryPanelProps> = ({
  onClose,
  isEmbed = false,
  mobilePlacement = 'bottom',
  zIndex,
  onMouseDown
}) => {
  const aiConfig = getPlatform().ai
  const toast = ToastImpl.value
  const send = useRemeshSend()
  const appStatusDomain = useRemeshDomain(AppStatusDomain())
  const userInfoDomain = useRemeshDomain(UserInfoDomain())
  const userInfo = useRemeshQuery(userInfoDomain.query.UserInfoQuery())

  const [language, setLanguage] = useState<Lang>(() => resolveAppLocale(userInfo?.language))
  const { summarize, loading, summary, clearSummary, restoreSummary } = useSummarize()
  const [pageText, setPageText] = useState('')
  const [apiKey, setApiKey] = useState(aiConfig.apiKey || '')
  const [apiProvider, setApiProvider] = useState<ApiProvider>('groq')
  const [showApiSettings, setShowApiSettings] = useState(false)
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([])
  const [chatError, setChatError] = useState<{ message: string; retryPrompt?: string } | null>(null)
  const [summaryError, setSummaryError] = useState<string | null>(null)
  const [chatInput, setChatInput] = useState('')
  const [chatLoading, setChatLoading] = useState(false)
  const [chatImages, setChatImages] = useState<ChatImageAttachment[]>([])
  const [suggestedQuestions, setSuggestedQuestions] = useState<PageSuggestion[]>([])
  const [suggestionsLoading, setSuggestionsLoading] = useState(false)
  const [suggestionsExpanded, setSuggestionsExpanded] = useState(() => !window.matchMedia('(max-width: 639px)').matches)
  const [isMobile, setIsMobile] = useState(() => window.matchMedia('(max-width: 639px)').matches)

  const chatListRef = useRef<HTMLDivElement | null>(null)
  const chatInputIsComposingRef = useRef(false)
  const chatMessagesRef = useRef<ChatMessage[]>([])
  const summarizeAbortRef = useRef<AbortController | null>(null)
  const chatAbortRef = useRef<AbortController | null>(null)
  const pageMetaRef = useRef({
    url: typeof window === 'undefined' ? '' : window.location.href,
    title: typeof document === 'undefined' ? '' : document.title
  })
  const historyEntryRef = useRef<SummaryHistoryEntry | null>(null)

  const text = SUMMARY_TEXT[language]
  const aiProxyEnabled = aiConfig.mode === 'proxy'
  const hasApiKey = aiProxyEnabled || Boolean(apiKey.trim()) || apiProvider === 'groq'
  const aiTopicSuggestionsEnabled = userInfo?.aiTopicSuggestionsEnabled !== false
  const embedPanelStyle = isEmbed ? resolveEmbedPanelStyle(isMobile, mobilePlacement) : undefined
  const pageHost = useMemo(() => {
    try {
      return pageMetaRef.current.url ? new URL(pageMetaRef.current.url).hostname.replace(/^www\./i, '') : ''
    } catch {
      return pageMetaRef.current.url
    }
  }, [])

  useEffect(() => {
    chatMessagesRef.current = chatMessages
  }, [chatMessages])

  useEffect(() => {
    setLanguage(resolveAppLocale(userInfo?.language))
  }, [userInfo?.language])

  useEffect(() => {
    const mediaQuery = window.matchMedia('(max-width: 639px)')
    const handleChange = () => setIsMobile(mediaQuery.matches)
    handleChange()
    mediaQuery.addEventListener('change', handleChange)
    return () => mediaQuery.removeEventListener('change', handleChange)
  }, [])

  useEffect(() => {
    return () => {
      summarizeAbortRef.current?.abort()
      chatAbortRef.current?.abort()
    }
  }, [])

  const reloadApiSettings = async () => {
    if (aiProxyEnabled) return
    try {
      const settings = await loadApiSettings()
      setApiProvider(settings.provider)
      setApiKey(settings.apiKey)
    } catch (error) {
      console.error('[WebTalk] Failed to load API settings', error)
    }
  }

  useEffect(() => {
    void reloadApiSettings()
  }, [aiProxyEnabled])

  useEffect(() => {
    let active = true
    try {
      const content = getPlatform().getPageContent()
      if (active) {
        if (content) setPageText(content)
        else setSummaryError(text.pageFail)
      }
    } catch {
      if (active) setSummaryError(text.pageFail)
    }
    return () => {
      active = false
    }
  }, [])

  const ensureHistoryEntry = (forceNew = false) => {
    if (!historyEntryRef.current || forceNew) {
      historyEntryRef.current = {
        id: nanoid(),
        url: pageMetaRef.current.url,
        title: pageMetaRef.current.title || pageMetaRef.current.url,
        summary: '',
        chatMessages: [],
        createdAt: Date.now()
      }
    }
    return historyEntryRef.current
  }

  const persistHistoryEntry = async (entry: SummaryHistoryEntry) => {
    try {
      const stored = await getPlatform().storage.get<SummaryHistoryEntry[]>('local', HISTORY_STORAGE_KEY)
      const list: SummaryHistoryEntry[] = Array.isArray(stored) ? stored : []
      const existIndex = list.findIndex((item) => item.id === entry.id)
      let nextList: SummaryHistoryEntry[]
      if (existIndex === -1) {
        nextList = [entry, ...list]
      } else {
        nextList = list.slice()
        nextList[existIndex] = entry
      }
      if (nextList.length > HISTORY_LIMIT) nextList = nextList.slice(0, HISTORY_LIMIT)
      await getPlatform().storage.set('local', HISTORY_STORAGE_KEY, nextList)
    } catch (error) {
      console.error('[WebTalk] Failed to save summary history', error)
    }
  }

  const removeHistoryEntry = async (entryId?: string) => {
    if (!entryId) return
    try {
      const stored = await getPlatform().storage.get<SummaryHistoryEntry[]>('local', HISTORY_STORAGE_KEY)
      const list: SummaryHistoryEntry[] = Array.isArray(stored) ? stored : []
      await getPlatform().storage.set(
        'local',
        HISTORY_STORAGE_KEY,
        list.filter((item) => item.id !== entryId)
      )
    } catch (error) {
      console.error('[WebTalk] Failed to delete summary history', error)
    }
  }

  const updateHistoryEntry = (updates: Partial<SummaryHistoryEntry>, options: { forceNew?: boolean } = {}) => {
    const base = ensureHistoryEntry(Boolean(options.forceNew))
    const entry = {
      ...base,
      ...updates,
      summary: updates.summary ?? base.summary,
      chatMessages: updates.chatMessages ?? base.chatMessages
    }
    historyEntryRef.current = entry
    void persistHistoryEntry(entry)
  }

  useEffect(() => {
    let active = true
    const restoreCachedEntry = async () => {
      try {
        const stored = await getPlatform().storage.get<SummaryHistoryEntry[]>('local', HISTORY_STORAGE_KEY)
        if (!active || !Array.isArray(stored)) return
        const match = stored.find((item) => item.url === pageMetaRef.current.url)
        if (!match) return
        historyEntryRef.current = match
        if (match.summary) restoreSummary(match.summary)
        if (Array.isArray(match.chatMessages) && match.chatMessages.length) {
          setChatMessages(match.chatMessages)
        }
      } catch (error) {
        console.error('[WebTalk] Failed to restore summary history', error)
      }
    }
    void restoreCachedEntry()
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!aiTopicSuggestionsEnabled || !pageText.trim()) return
    let active = true
    setSuggestionsLoading(true)
    requestPageSuggestions({
      pageTitle: pageMetaRef.current.title,
      pageUrl: pageMetaRef.current.url,
      pageText,
      language
    })
      .then((result) => {
        if (active) setSuggestedQuestions(result.workspace)
      })
      .catch(() => {
        if (active) setSuggestedQuestions([])
      })
      .finally(() => {
        if (active) setSuggestionsLoading(false)
      })
    return () => {
      active = false
    }
  }, [aiTopicSuggestionsEnabled, language, pageText])

  useEffect(() => {
    if (chatListRef.current) {
      chatListRef.current.scrollTop = chatListRef.current.scrollHeight
    }
  }, [chatMessages.length, chatError, chatLoading, summary])

  const appendChatMessage = (message: ChatMessage) => {
    const next = [...chatMessagesRef.current, message]
    chatMessagesRef.current = next
    setChatMessages(next)
    updateHistoryEntry({ chatMessages: next })
  }

  const handleClear = () => {
    if ((summary || chatMessages.length > 0) && !window.confirm(text.clearConfirm)) return
    summarizeAbortRef.current?.abort()
    chatAbortRef.current?.abort()
    void removeHistoryEntry(historyEntryRef.current?.id)
    clearSummary()
    chatMessagesRef.current = []
    setChatMessages([])
    setChatError(null)
    setSummaryError(null)
    setChatInput('')
    setChatImages([])
    historyEntryRef.current = null
  }

  const handleOpenHistory = () => {
    getPlatform().openHistory()
  }

  const handleSwitchToChat = () => {
    send(appStatusDomain.command.UpdateOpenCommand(true))
    onClose()
  }

  const onClickSummarize = async () => {
    if (!hasApiKey) {
      setSummaryError(text.needApiKey)
      setShowApiSettings(true)
      return
    }
    const content = pageText.trim() || getPlatform().getPageContent().trim()
    if (!content) {
      setSummaryError(text.noText)
      return
    }
    setPageText(content)
    setSummaryError(null)
    summarizeAbortRef.current?.abort()
    const controller = new AbortController()
    summarizeAbortRef.current = controller

    try {
      const nextSummary = await summarize(content, language, {
        pageTitle: pageMetaRef.current.title,
        pageUrl: pageMetaRef.current.url,
        signal: controller.signal
      })
      if (!nextSummary) return
      // Only replace previous conversation after the new summary succeeds.
      chatMessagesRef.current = []
      setChatMessages([])
      setChatError(null)
      updateHistoryEntry({ summary: nextSummary, chatMessages: [], createdAt: Date.now() }, { forceNew: true })
    } catch (error) {
      if (controller.signal.aborted) return
      const message = error instanceof Error ? error.message : String(error)
      setSummaryError(message)
      toast.error(message)
    }
  }

  const handleCopySummary = async () => {
    if (!summary) return
    try {
      await navigator.clipboard.writeText(summary)
      toast.success(text.copied)
    } catch {
      toast.error(text.copyFail)
    }
  }

  const handleExportMarkdown = () => {
    if (!summary) return
    const blob = new Blob([summary], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `webtalk-summary-${Date.now()}.md`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const handleSelectImages = async (files: File[]) => {
    const nextAttachments: ChatImageAttachment[] = []
    for (const file of files.slice(0, 4)) {
      try {
        const blob = await compressImage({
          input: file,
          targetSize: 120 * 1024,
          outputType: file.size > 120 * 1024 ? 'image/webp' : undefined
        })
        const dataUrl = await blobToBase64(blob)
        nextAttachments.push({ id: nanoid(), name: file.name, dataUrl })
      } catch {
        toast.error(text.imageReadFailed)
      }
    }
    if (nextAttachments.length) {
      setChatImages((prev) => [...prev, ...nextAttachments].slice(0, 4))
    }
  }

  const handleSendChat = async (overridePrompt?: string) => {
    const prompt = (overridePrompt ?? chatInput).trim()
    const currentImages = overridePrompt ? [] : chatImages
    if ((!prompt && currentImages.length === 0) || chatLoading) return
    if (!hasApiKey) {
      setChatError({ message: text.needApiKey })
      setShowApiSettings(true)
      return
    }

    const userContent = prompt || '[Image]'
    const priorHistory = (
      overridePrompt && chatMessagesRef.current.at(-1)?.role === 'user' && chatMessagesRef.current.at(-1)?.content === userContent
        ? chatMessagesRef.current.slice(0, -1)
        : chatMessagesRef.current
    )
      .slice(-10)
      .map((msg) => ({ role: msg.role, content: msg.content }))
    const userMessage: ChatMessage = {
      id: nanoid(),
      role: 'user',
      content: userContent
    }
    if (!overridePrompt) {
      appendChatMessage(userMessage)
      setChatInput('')
      setChatImages([])
    }
    setChatError(null)
    setChatLoading(true)

    chatAbortRef.current?.abort()
    const controller = new AbortController()
    chatAbortRef.current = controller

    try {
      const result = await requestAiChatReply({
        prompt: userContent,
        pageTitle: pageMetaRef.current.title,
        pageUrl: pageMetaRef.current.url,
        pageText,
        pageSummary: summary,
        imageDataUrls: currentImages.map((img) => img.dataUrl),
        conversationHistory: priorHistory,
        language,
        mode: 'workspace',
        signal: controller.signal
      })
      appendChatMessage({
        id: nanoid(),
        role: 'assistant',
        content: result.content
      })
    } catch (error) {
      if (controller.signal.aborted) return
      const message = error instanceof Error ? error.message : String(error)
      // Keep errors out of persisted conversation history so follow-ups stay clean.
      setChatError({ message, retryPrompt: userContent })
    } finally {
      if (chatAbortRef.current === controller) {
        setChatLoading(false)
      }
    }
  }

  const handleInsertSuggestion = (prompt: string) => {
    setChatInput(prompt)
  }

  const hasStartedChat = Boolean(summary) || chatMessages.length > 0 || Boolean(chatError)
  const focusRingClass =
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background'

  return (
    <motion.div
      role="dialog"
      aria-label={text.title}
      initial={{ opacity: 0, x: '100%' }}
      animate={{ opacity: 1, x: '0%' }}
      exit={{ opacity: 0, x: '100%' }}
      transition={{ duration: 0.25, ease: 'easeInOut' }}
      style={{ zIndex, ...(embedPanelStyle ?? { width: 'min(440px, 100vw)' }) }}
      onMouseDown={onMouseDown}
      className="fixed top-0 right-0 z-infinity flex h-full max-w-full flex-col overflow-hidden border-l-2 border-primary dark:border-border bg-background font-sans text-foreground shadow-[-12px_0_36px_rgba(23,50,77,0.16)] dark:shadow-[-12px_0_40px_rgba(0,0,0,0.55)]"
    >
      {/* Header */}
      <header className="relative z-10 flex h-15 shrink-0 items-center justify-between border-b-2 border-primary/15 dark:border-border bg-background dark:bg-card px-4 before:absolute before:inset-x-0 before:top-0 before:h-[3px] before:bg-saffron">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-xl border-2 border-primary bg-saffron text-ink dark:border-saffron dark:bg-popover dark:text-saffron">
            <SparklesIcon size={17} strokeWidth={1.8} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-[15px] font-bold tracking-tight text-foreground">{text.title}</h2>
            <p className="truncate text-xs font-medium text-muted-foreground mt-0.5">{text.subtitle}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {!isEmbed && (
            <button
              type="button"
              onClick={handleOpenHistory}
              title={text.history}
              aria-label={text.history}
              className={cn(
                'flex size-8 items-center justify-center rounded-full border border-border bg-popover text-foreground transition-colors hover:bg-saffron hover:text-ink dark:bg-card dark:hover:bg-saffron dark:hover:text-deep-blue-dark',
                focusRingClass
              )}
            >
              <HistoryIcon size={14} strokeWidth={1.8} />
            </button>
          )}
          {!aiProxyEnabled && (
            <button
              type="button"
              onClick={() => setShowApiSettings((prev) => !prev)}
              title={text.settings}
              aria-label={text.settings}
              aria-expanded={showApiSettings}
              className={cn(
                'flex size-8 items-center justify-center rounded-full border border-border bg-popover text-foreground transition-colors hover:bg-saffron hover:text-ink dark:bg-card dark:hover:bg-saffron dark:hover:text-deep-blue-dark',
                showApiSettings && 'bg-saffron text-ink dark:bg-saffron dark:text-deep-blue-dark',
                focusRingClass
              )}
            >
              <SettingsIcon size={14} strokeWidth={1.8} />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            title={text.close}
            aria-label={text.close}
            className={cn(
              'flex size-8 items-center justify-center rounded-full border border-border bg-popover text-foreground transition-colors hover:bg-saffron hover:text-ink dark:bg-card dark:hover:bg-saffron dark:hover:text-deep-blue-dark',
              focusRingClass
            )}
          >
            <XIcon size={14} strokeWidth={2} />
          </button>
        </div>
      </header>

      {/* Body */}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden px-3.5 py-3">
        {showApiSettings && !aiProxyEnabled && (
          <div className="max-h-[65%] shrink-0 overflow-y-auto pr-0.5">
            <ApiSettingsForm
              compact
              onSaved={() => {
                void reloadApiSettings()
                setShowApiSettings(false)
              }}
              onCancel={() => setShowApiSettings(false)}
            />
          </div>
        )}

        {summaryError && (
          <div
            role="alert"
            className="flex shrink-0 items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            <AlertCircleIcon size={15} strokeWidth={1.8} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 leading-relaxed">{summaryError}</span>
            <button
              type="button"
              onClick={() => setSummaryError(null)}
              aria-label="關閉錯誤提示"
              className={cn('shrink-0 rounded p-0.5 hover:bg-destructive/15', focusRingClass)}
            >
              <XIcon size={12} />
            </button>
          </div>
        )}

        {aiTopicSuggestionsEnabled && (suggestionsLoading || suggestedQuestions.length > 0) && (
          <div className="shrink-0 rounded-xl border border-border bg-card/80 p-2.5">
            <button
              type="button"
              onClick={() => setSuggestionsExpanded((prev) => !prev)}
              aria-expanded={suggestionsExpanded}
              className={cn('flex w-full items-center justify-between text-left text-xs font-semibold text-foreground', focusRingClass)}
            >
              <span className="flex items-center gap-1.5">
                <SparklesIcon size={12} strokeWidth={1.8} className="text-primary" aria-hidden="true" />
                {suggestionsLoading ? text.suggestionsLoading : text.suggestedTitle}
              </span>
              <ChevronDown
                size={14}
                className={cn('text-muted-foreground transition-transform', suggestionsExpanded && 'rotate-180')}
              />
            </button>
            {suggestionsExpanded && suggestedQuestions.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {suggestedQuestions.map((item, index) => (
                  <button
                    key={`${item.label}-${index}`}
                    type="button"
                    onClick={() => handleInsertSuggestion(item.prompt)}
                    title={item.prompt}
                    className={cn(
                      'rounded-full border border-primary/40 bg-saffron/90 px-3 py-1 text-left text-xs font-semibold text-ink transition-colors hover:bg-saffron dark:border-saffron/60 dark:bg-saffron/15 dark:text-saffron dark:hover:bg-saffron dark:hover:text-deep-blue-dark',
                      focusRingClass
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {!hasStartedChat ? (
          <div className="my-auto flex flex-1 flex-col items-center justify-center gap-y-3.5 rounded-2xl border-[1.5px] border-border bg-muted/60 p-6 text-center shadow-xs dark:bg-card">
            <div className="flex size-11 items-center justify-center rounded-xl border-2 border-primary bg-saffron text-ink dark:border-saffron dark:text-deep-blue-dark">
              <SparklesIcon size={20} strokeWidth={1.8} aria-hidden="true" />
            </div>
            <p className="max-w-[300px] text-sm font-medium leading-relaxed text-muted-foreground">{text.noContent}</p>
            <button
              type="button"
              onClick={() => void onClickSummarize()}
              disabled={loading}
              className={cn(
                'flex h-9 items-center justify-center rounded-xl border-[1.5px] border-primary bg-primary px-4 text-sm font-bold text-primary-foreground shadow-xs transition-colors hover:bg-primary/90 disabled:opacity-50',
                focusRingClass
              )}
            >
              {loading ? text.loading : text.summarize}
            </button>
          </div>
        ) : (
          <div ref={chatListRef} onWheel={(e) => e.stopPropagation()} className="flex-1 space-y-4 overflow-y-auto px-0.5 py-1">
            {summary && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 px-0.5 text-xs text-muted-foreground">
                  <span className="truncate font-semibold text-foreground">
                    {text.summarySectionTitle}
                    {pageHost ? ` · ${pageHost}` : ''}
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void onClickSummarize()}
                      disabled={loading}
                      title={text.retry}
                      aria-label={text.retry}
                      className={cn('flex size-7 items-center justify-center rounded-lg hover:bg-muted disabled:opacity-50', focusRingClass)}
                    >
                      <RefreshCwIcon size={13} className={cn(loading && 'animate-spin')} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopySummary()}
                      title={text.copy}
                      aria-label={text.copy}
                      className={cn('flex size-7 items-center justify-center rounded-lg hover:bg-muted', focusRingClass)}
                    >
                      <CopyIcon size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={handleExportMarkdown}
                      title={text.markdown}
                      aria-label={text.markdown}
                      className={cn('flex size-7 items-center justify-center rounded-lg hover:bg-muted', focusRingClass)}
                    >
                      <FileTextIcon size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={handleClear}
                      title={text.clear}
                      aria-label={text.clear}
                      className={cn('flex size-7 items-center justify-center rounded-lg hover:bg-destructive/10 hover:text-destructive', focusRingClass)}
                    >
                      <Trash2Icon size={13} />
                    </button>
                  </div>
                </div>
                <div className="rounded-2xl border border-border bg-card p-3.5 text-sm shadow-2xs">
                  <Markdown className="prose-sm max-w-none">{summary}</Markdown>
                </div>
              </div>
            )}

            {chatMessages.map((msg) => {
              const isUser = msg.role === 'user'
              return (
                <div key={msg.id} className={cn('flex', isUser ? 'justify-end' : 'justify-start')}>
                  <div
                    className={cn(
                      'max-w-[90%] rounded-2xl px-3.5 py-2.5 text-sm shadow-2xs',
                      isUser
                        ? 'bg-primary text-primary-foreground font-medium whitespace-pre-wrap'
                        : 'border border-border bg-card text-foreground'
                    )}
                  >
                    {isUser ? msg.content : <Markdown className="prose-sm max-w-none">{msg.content}</Markdown>}
                  </div>
                </div>
              )
            })}

            {chatLoading && (
              <div className="flex justify-start" role="status" aria-live="polite">
                <div className="rounded-2xl border border-border bg-card px-3.5 py-2 text-xs font-medium text-muted-foreground">
                  {text.thinking}
                </div>
              </div>
            )}

            {chatError && (
              <div
                role="alert"
                className="flex items-start justify-between gap-2 rounded-2xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
              >
                <div className="flex items-start gap-2 min-w-0">
                  <AlertCircleIcon size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
                  <span className="leading-relaxed break-words">{chatError.message}</span>
                </div>
                {chatError.retryPrompt && (
                  <button
                    type="button"
                    onClick={() => void handleSendChat(chatError.retryPrompt)}
                    className={cn('shrink-0 rounded-lg border border-destructive/40 px-2 py-1 font-semibold hover:bg-destructive/15', focusRingClass)}
                  >
                    {text.retry}
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        <WebMcpToolsPanel />
      </div>

      {/* Composer Footer */}
      <footer className="shrink-0 border-t border-border bg-background px-3.5 pb-3 pt-2.5">
        {chatImages.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5" aria-label={text.imagePreviewTitle}>
            {chatImages.map((img) => (
              <div key={img.id} className="relative size-12 overflow-hidden rounded-lg border border-border bg-card">
                <img src={img.dataUrl} alt={img.name} className="size-full object-cover" />
                <button
                  type="button"
                  onClick={() => setChatImages((prev) => prev.filter((item) => item.id !== img.id))}
                  aria-label={`移除 ${img.name}`}
                  className={cn(
                    'absolute -right-1 -top-1 flex size-6 items-center justify-center rounded-full border border-border bg-background/95 text-foreground shadow-xs hover:bg-destructive hover:text-destructive-foreground',
                    focusRingClass
                  )}
                >
                  <XIcon size={12} />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="rounded-2xl border border-input bg-card p-2 shadow-2xs focus-within:ring-2 focus-within:ring-ring">
          <MessageInput
            value={chatInput}
            onChange={(event) => setChatInput(event.target.value)}
            onCompositionStart={() => {
              chatInputIsComposingRef.current = true
            }}
            onCompositionEnd={() => {
              chatInputIsComposingRef.current = false
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !chatInputIsComposingRef.current) {
                event.preventDefault()
                void handleSendChat()
              }
            }}
            placeholder={text.chatPlaceholder}
            className="min-h-[42px] max-h-28 resize-none border-0 bg-transparent px-1.5 py-1 text-sm shadow-none focus-visible:ring-0"
          />
          <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-border/50 pt-1.5">
            <div className="flex items-center gap-1">
              <PanelModeSwitch active="ai" onChat={handleSwitchToChat} chatLabel={text.chatTab} aiLabel={text.aiTab} />
              <ImageButton
                multiple
                disabled={chatLoading}
                onSelectMultiple={(files) => void handleSelectImages(files)}
              />
            </div>
            <button
              type="button"
              onClick={() => void handleSendChat()}
              disabled={chatLoading || (!chatInput.trim() && chatImages.length === 0)}
              className={cn(
                'flex h-8.5 items-center justify-center gap-1 rounded-xl border-[1.5px] border-primary bg-primary px-3.5 text-xs font-bold text-primary-foreground shadow-xs transition-colors hover:bg-primary/90 disabled:opacity-50',
                focusRingClass
              )}
            >
              <span>{text.send}</span>
              <CornerDownLeftIcon size={11} aria-hidden="true" />
            </button>
          </div>
        </div>
      </footer>
    </motion.div>
  )
}

SummaryPanel.displayName = 'SummaryPanel'
export default SummaryPanel
