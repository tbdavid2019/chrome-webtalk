import { getPlatform } from '@/platform'
import { HISTORY_LIMIT, HISTORY_STORAGE_KEY, type SummaryHistoryEntry } from '@/types/summaryHistory'

export const findHistoryEntryByUrl = async (url: string): Promise<SummaryHistoryEntry | null> => {
  const stored = await getPlatform().storage.get<SummaryHistoryEntry[]>('local', HISTORY_STORAGE_KEY)
  if (!Array.isArray(stored)) return null
  return stored.find((item) => item.url === url) ?? null
}

export const persistSummaryHistoryEntry = async (entry: SummaryHistoryEntry): Promise<void> => {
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
}

export const removeSummaryHistoryEntry = async (entryId?: string): Promise<void> => {
  if (!entryId) return
  const stored = await getPlatform().storage.get<SummaryHistoryEntry[]>('local', HISTORY_STORAGE_KEY)
  const list: SummaryHistoryEntry[] = Array.isArray(stored) ? stored : []
  await getPlatform().storage.set(
    'local',
    HISTORY_STORAGE_KEY,
    list.filter((item) => item.id !== entryId)
  )
}
