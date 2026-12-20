import { useCallback, useEffect, useMemo, useState } from 'react'
import { ExternalLinkIcon, HistoryIcon, SearchIcon, Trash2Icon } from 'lucide-react'
import { browser, type Browser } from 'wxt/browser'
import { Markdown } from '@/components/Markdown'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { USER_INFO_STORAGE_KEY } from '@/constants/config'
import { ChatMessage, SummaryHistoryEntry, HISTORY_STORAGE_KEY } from '@/types/summaryHistory'
import { checkDarkMode, cn, isSafeHttpUrl, subscribeDarkModeChange } from '@/utils'

if (typeof browser === 'undefined' || !browser.storage) {
  console.error('此頁面只能在 Chrome 擴充套件環境中運行')
}

const sortEntries = (entries: SummaryHistoryEntry[]) =>
  [...entries].sort((a, b) => b.createdAt - a.createdAt)

const HistoryApp = () => {
  const [entries, setEntries] = useState<SummaryHistoryEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [systemIsDark, setSystemIsDark] = useState(() => checkDarkMode())
  const [themePreference, setThemePreference] = useState<'light' | 'dark' | 'system'>('system')

  useEffect(() => {
    return subscribeDarkModeChange(setSystemIsDark)
  }, [])

  useEffect(() => {
    const syncTheme = async () => {
      try {
        const localData = await browser.storage.local.get(USER_INFO_STORAGE_KEY)
        const syncData = await browser.storage.sync
          .get(USER_INFO_STORAGE_KEY)
          .catch(() => ({}) as Record<string, unknown>)
        const info = (localData[USER_INFO_STORAGE_KEY] ?? syncData[USER_INFO_STORAGE_KEY]) as
          | { themeMode?: 'light' | 'dark' | 'system' }
          | undefined
        if (info?.themeMode === 'light' || info?.themeMode === 'dark' || info?.themeMode === 'system') {
          setThemePreference(info.themeMode)
        }
      } catch {
        // Keep system preference when storage read fails.
      }
    }
    void syncTheme()
    const listener = (changes: Record<string, Browser.storage.StorageChange>) => {
      if (USER_INFO_STORAGE_KEY in changes) {
        void syncTheme()
      }
    }
    browser.storage.onChanged.addListener(listener)
    return () => browser.storage.onChanged.removeListener(listener)
  }, [])

  const isDark = themePreference === 'system' ? systemIsDark : themePreference === 'dark'

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark)
    document.documentElement.classList.toggle('light', !isDark)
  }, [isDark])

  const loadHistory = useCallback(async () => {
    const stored = await browser.storage.local.get(HISTORY_STORAGE_KEY)
    const list = Array.isArray(stored[HISTORY_STORAGE_KEY]) ? stored[HISTORY_STORAGE_KEY] : []
    setEntries(sortEntries(list as SummaryHistoryEntry[]))
    setLoading(false)
  }, [])

  useEffect(() => {
    void loadHistory()
    const listener = (changes: Record<string, Browser.storage.StorageChange>, areaName: string) => {
      if (areaName === 'local' && HISTORY_STORAGE_KEY in changes) {
        void loadHistory()
      }
    }
    browser.storage.onChanged.addListener(listener)
    return () => browser.storage.onChanged.removeListener(listener)
  }, [loadHistory])

  const clearHistory = async () => {
    if (!window.confirm('確定要清除所有 AI 摘要與對話紀錄嗎？此操作無法復原。')) return
    await browser.storage.local.remove(HISTORY_STORAGE_KEY)
    setEntries([])
  }

  const deleteEntry = async (id: string) => {
    if (!window.confirm('確定要刪除這筆紀錄嗎？')) return
    const next = entries.filter((entry) => entry.id !== id)
    await browser.storage.local.set({ [HISTORY_STORAGE_KEY]: next })
    setEntries(next)
  }

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return entries
    return entries.filter((entry) => {
      const hay = `${entry.title || ''} ${entry.url || ''} ${entry.summary || ''} ${entry.chatMessages
        .map((m) => m.content)
        .join(' ')}`.toLowerCase()
      return hay.includes(q)
    })
  }, [entries, searchQuery])

  const historyContent = useMemo(() => {
    if (loading) {
      return <p className="text-sm text-muted-foreground">載入紀錄中…</p>
    }
    if (entries.length === 0) {
      return (
        <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-border bg-card p-12 text-center">
          <HistoryIcon className="size-8 text-muted-foreground" strokeWidth={1.75} aria-hidden="true" />
          <p className="text-sm font-medium text-foreground">尚無 AI 摘要與對話紀錄</p>
          <p className="text-xs text-muted-foreground">在任何網頁打開 WebTalk 的 AI 面板產生摘要後，會自動保存在這裡。</p>
        </div>
      )
    }
    if (filteredEntries.length === 0) {
      return <p className="text-sm text-muted-foreground">找不到符合「{searchQuery}」的紀錄。</p>
    }
    return filteredEntries.map((entry) => (
      <HistoryCard key={entry.id} entry={entry} onDelete={() => void deleteEntry(entry.id)} />
    ))
  }, [entries.length, filteredEntries, loading, searchQuery])

  return (
    <div className={cn('min-h-screen bg-background text-foreground font-sans', isDark && 'dark')}>
      <div className="fixed inset-x-0 top-0 z-20 h-[3px] bg-saffron" aria-hidden="true" />
      <div className="mx-auto flex max-w-4xl flex-col gap-6 px-4 sm:px-6 py-10">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">AI 對話與摘要紀錄</h1>
            <p className="mt-1 text-sm text-muted-foreground">每筆紀錄保留網頁連結、摘要內容與後續追問對話。</p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void clearHistory()}
              disabled={entries.length === 0}
              className="gap-1.5"
            >
              <Trash2Icon size={14} strokeWidth={1.8} aria-hidden="true" />
              清除全部
            </Button>
          </div>
        </header>

        {entries.length > 0 && (
          <div className="relative">
            <SearchIcon
              size={15}
              strokeWidth={1.8}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="搜尋標題、網址、摘要或對話內容…"
              aria-label="搜尋歷史紀錄"
              className="pl-9 bg-card"
            />
          </div>
        )}

        <div className="space-y-4">{historyContent}</div>
      </div>
    </div>
  )
}

const HistoryCard = ({ entry, onDelete }: { entry: SummaryHistoryEntry; onDelete: () => void }) => {
  const formattedDate = new Date(entry.createdAt).toLocaleString()

  const handleOpenPage = () => {
    if (isSafeHttpUrl(entry.url)) {
      window.open(entry.url, '_blank', 'noopener,noreferrer')
    }
  }

  return (
    <article className="space-y-3 rounded-2xl border border-border bg-card p-5 shadow-xs text-card-foreground">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={handleOpenPage}
            disabled={!isSafeHttpUrl(entry.url)}
            className="inline-flex items-center gap-1.5 text-left text-base font-bold text-foreground hover:underline disabled:no-underline"
            title={entry.url}
          >
            <span className="truncate">{entry.title || entry.url}</span>
            {isSafeHttpUrl(entry.url) && <ExternalLinkIcon size={13} strokeWidth={1.8} className="shrink-0 text-muted-foreground" />}
          </button>
          <p className="truncate text-xs text-muted-foreground mt-0.5">{entry.url}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs font-medium text-muted-foreground tabular-nums">{formattedDate}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onDelete}
            className="size-8 text-muted-foreground hover:text-destructive"
            title="刪除此筆紀錄"
            aria-label="刪除此筆紀錄"
          >
            <Trash2Icon size={14} strokeWidth={1.8} />
          </Button>
        </div>
      </div>
      {entry.summary && (
        <div className="space-y-1.5 rounded-xl border border-border/80 bg-muted/50 p-3.5 text-sm text-foreground">
          <p className="text-xs font-semibold text-muted-foreground">摘要</p>
          <Markdown className="prose-sm max-w-none">{entry.summary}</Markdown>
        </div>
      )}
      {entry.chatMessages?.length > 0 && (
        <div className="space-y-2 rounded-xl border border-border/80 bg-muted/30 p-3.5">
          <p className="text-xs font-semibold text-muted-foreground">對話紀錄</p>
          <div className="space-y-2">
            {entry.chatMessages.map((message) => (
              <ChatBubble key={message.id} message={message} />
            ))}
          </div>
        </div>
      )}
    </article>
  )
}

const ChatBubble = ({ message }: { message: ChatMessage }) => {
  const isUser = message.role === 'user'
  return (
    <div className={cn('flex', isUser ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'max-w-[90%] rounded-xl px-3.5 py-2 text-sm shadow-2xs',
          isUser ? 'bg-primary text-primary-foreground font-medium' : 'border border-border bg-background text-foreground'
        )}
      >
        {isUser ? message.content : <Markdown className="prose-sm max-w-none">{message.content}</Markdown>}
      </div>
    </div>
  )
}

export default HistoryApp
