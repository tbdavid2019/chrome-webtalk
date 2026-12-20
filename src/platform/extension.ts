import { browser } from 'wxt/browser'
import { EVENT } from '@/constants/event'
import { messenger } from '@/messenger'
import {
  FALLBACK_GROQ_BASE_URL,
  FALLBACK_GROQ_MODEL,
  FALLBACK_GROQ_VISION_MODEL
} from '@/constants/apiDefaults'
import type { PlatformAdapter, PlatformNotificationMessage, PlatformStorage, PlatformStorageArea } from './index'

const localWatchers = new Set<(key: string) => void>()

const notifyLocalWatchers = (key: string) => {
  localWatchers.forEach((callback) => callback(key))
}

const directStorage: PlatformStorage = {
  async get<T>(area: PlatformStorageArea, key: string) {
    const result = await browser.storage[area].get(key)
    return (result[key] as T | undefined) ?? null
  },
  async getAll(area) {
    return browser.storage[area].get()
  },
  async set(area, key, value) {
    await browser.storage[area].set({ [key]: value })
  },
  async remove(area, key) {
    await browser.storage[area].remove(key)
  },
  async clear(area) {
    await browser.storage[area].clear()
  },
  watch(area, callback) {
    const listener = (changes: Record<string, { newValue?: unknown }>) => {
      Object.keys(changes).forEach(callback)
    }
    browser.storage[area].onChanged.addListener(listener)
    return () => browser.storage[area].onChanged.removeListener(listener)
  }
}

// Content scripts cannot read storage.local directly when TRUSTED_CONTEXTS is enabled.
// Non-secret keys (history, avatars, P2P identity) go through background SW; webtalkApiSettings is blocked there.
const contentScriptStorage: PlatformStorage = {
  async get<T>(area: PlatformStorageArea, key: string) {
    if (area === 'local') {
      return ((await messenger.sendMessage(EVENT.STORAGE_LOCAL_GET, key)) as T | null) ?? null
    }
    return directStorage.get<T>(area, key)
  },
  async getAll(area) {
    if (area === 'local') {
      return (await messenger.sendMessage(EVENT.STORAGE_LOCAL_GET_ALL, undefined)) ?? {}
    }
    return directStorage.getAll(area)
  },
  async set(area, key, value) {
    if (area === 'local') {
      await messenger.sendMessage(EVENT.STORAGE_LOCAL_SET, { key, value })
      notifyLocalWatchers(key)
      return
    }
    return directStorage.set(area, key, value)
  },
  async remove(area, key) {
    if (area === 'local') {
      await messenger.sendMessage(EVENT.STORAGE_LOCAL_REMOVE, key)
      notifyLocalWatchers(key)
      return
    }
    return directStorage.remove(area, key)
  },
  async clear(area) {
    if (area === 'local') {
      await messenger.sendMessage(EVENT.STORAGE_LOCAL_CLEAR, undefined)
      notifyLocalWatchers('')
      return
    }
    return directStorage.clear(area)
  },
  watch(area, callback) {
    if (area === 'local') {
      localWatchers.add(callback)
      return () => localWatchers.delete(callback)
    }
    return directStorage.watch(area, callback)
  }
}

const openSettings = () => {
  void messenger.sendMessage(EVENT.OPTIONS_PAGE_OPEN, undefined)
}

const openHistory = () => {
  window.open(browser.runtime.getURL('/history.html'), '_blank', 'noopener,noreferrer')
}

const pushNotification = async (message: PlatformNotificationMessage) => {
  await messenger.sendMessage(EVENT.NOTIFICATION_PUSH, message as any)
  return message.id
}

export const createTrustedExtensionPlatform = (): PlatformAdapter => ({
  storage: directStorage,
  ai: {
    mode: 'direct',
    endpoint: FALLBACK_GROQ_BASE_URL,
    apiKey: '',
    model: FALLBACK_GROQ_MODEL,
    visionModel: FALLBACK_GROQ_VISION_MODEL
  },
  getPageContent: () => '',
  openSettings,
  openHistory,
  pushNotification
})

export const createExtensionPlatform = (): PlatformAdapter => ({
  storage: contentScriptStorage,
  ai: {
    mode: 'direct',
    endpoint: FALLBACK_GROQ_BASE_URL,
    apiKey: '',
    model: FALLBACK_GROQ_MODEL,
    visionModel: FALLBACK_GROQ_VISION_MODEL,
    complete: (input) => messenger.sendMessage(EVENT.AI_COMPLETION, input),
    getConfigMeta: () => messenger.sendMessage(EVENT.API_SETTINGS_GET_META, undefined)
  },
  getPageContent: () => document.body?.innerText ?? '',
  openSettings,
  openHistory,
  pushNotification
})
