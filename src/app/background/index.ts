import { EVENT } from '@/constants/event'
import { messenger } from '@/messenger'
import { configurePlatform } from '@/platform'
import { createTrustedExtensionPlatform } from '@/platform/extension'
import { loadAiApiConfig, requestAiCompletion } from '@/utils/aiClient'
import { isSafeHttpUrl } from '@/utils/url'
import { browser } from 'wxt/browser'
import { defineBackground } from 'wxt/utils/define-background'

const PROTECTED_LOCAL_KEYS = new Set(['webtalkApiSettings'])

interface StoredNotificationTab {
  id?: number
  url?: string
  windowId?: number
}

const SESSION_NOTIFICATION_KEY = 'webtalkNotificationTabs'
const memoryNotificationTabs = new Map<string, StoredNotificationTab>()

const getOrigin = (rawUrl?: string): string | null => {
  if (!rawUrl) return null
  try {
    return new URL(rawUrl).origin
  } catch {
    return null
  }
}

const saveNotificationTab = async (id: string, tab: StoredNotificationTab) => {
  memoryNotificationTabs.set(id, tab)
  try {
    const existing =
      ((await browser.storage.session?.get(SESSION_NOTIFICATION_KEY))?.[SESSION_NOTIFICATION_KEY] as Record<
        string,
        StoredNotificationTab
      >) ?? {}
    existing[id] = tab
    const entries = Object.entries(existing).slice(-50)
    await browser.storage.session?.set({ [SESSION_NOTIFICATION_KEY]: Object.fromEntries(entries) })
  } catch {
    // Fallback to in-memory map if session storage is unavailable.
  }
}

const popNotificationTab = async (id: string): Promise<StoredNotificationTab | undefined> => {
  const cached = memoryNotificationTabs.get(id)
  memoryNotificationTabs.delete(id)
  try {
    const existing =
      ((await browser.storage.session?.get(SESSION_NOTIFICATION_KEY))?.[SESSION_NOTIFICATION_KEY] as Record<
        string,
        StoredNotificationTab
      >) ?? {}
    const tab = cached ?? existing[id]
    if (id in existing) {
      delete existing[id]
      await browser.storage.session?.set({ [SESSION_NOTIFICATION_KEY]: existing })
    }
    return tab
  } catch {
    return cached
  }
}

const focusNotificationTab = async (id: string) => {
  const fromTab = await popNotificationTab(id)
  if (!fromTab) return
  if (fromTab.id != null) {
    try {
      const tab = await browser.tabs.get(fromTab.id)
      await browser.tabs.update(tab.id!, { active: true, highlighted: true })
      if (tab.windowId != null) {
        await browser.windows.update(tab.windowId, { focused: true })
      }
      return
    } catch {
      // Tab may have been closed; fall through to open URL if safe.
    }
  }
  if (isSafeHttpUrl(fromTab.url)) {
    await browser.tabs.create({ url: fromTab.url }).catch(() => undefined)
  }
}

export default defineBackground({
  type: 'module',
  main() {
    configurePlatform(createTrustedExtensionPlatform())

    // Restrict browser.storage.local to trusted extension contexts (background, options, history)
    // so arbitrary https://*/* content scripts cannot read plaintext BYOK API keys.
    const storageLocal = browser.storage.local as typeof browser.storage.local & {
      setAccessLevel?: (options: { accessLevel: 'TRUSTED_CONTEXTS' | 'TRUSTED_AND_UNTRUSTED_CONTEXTS' }) => Promise<void>
    }
    void storageLocal.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' })?.catch(() => undefined)

    browser.action.onClicked.addListener(async () => {
      try {
        const tabs = await browser.tabs.query({ active: true, currentWindow: true })
        if (tabs[0]?.id != null) {
          await browser.tabs.sendMessage(tabs[0].id, { action: 'toggleButtonsHidden' }).catch(() => undefined)
        }
      } catch {
        // Ignore restricted tabs (chrome://, Web Store, etc.).
      }
    })

    messenger.onMessage(EVENT.OPTIONS_PAGE_OPEN, () => {
      browser.runtime.openOptionsPage().catch(() => undefined)
    })

    messenger.onMessage(EVENT.NOTIFICATION_PUSH, async ({ data: message, sender }) => {
      const senderUrl = sender.tab?.url
      const senderOrigin = getOrigin(senderUrl)
      if (!senderOrigin || !message?.id) return

      const tabs = await browser.tabs.query({ active: true }).catch(() => [])
      const hasActiveSameSiteTab = tabs.some((tab) => getOrigin(tab.url) === senderOrigin)
      if (hasActiveSameSiteTab) return

      const notificationId = await browser.notifications
        .create(String(message.id), {
          type: 'basic',
          iconUrl: typeof message.userAvatar === 'string' && message.userAvatar ? message.userAvatar : 'logo.png',
          title: typeof message.username === 'string' ? message.username.slice(0, 80) : 'WebTalk 333',
          message: typeof message.body === 'string' ? message.body.slice(0, 500) : '',
          contextMessage: senderOrigin
        })
        .catch(() => undefined)

      if (notificationId !== undefined) {
        await saveNotificationTab(String(message.id), {
          id: sender.tab?.id,
          url: senderUrl,
          windowId: sender.tab?.windowId
        })
      }
    })

    messenger.onMessage(EVENT.NOTIFICATION_CLEAR, async ({ data: id }) => {
      await popNotificationTab(String(id))
      await browser.notifications.clear(String(id)).catch(() => undefined)
    })

    messenger.onMessage(EVENT.STORAGE_LOCAL_GET, async ({ data: key }) => {
      if (PROTECTED_LOCAL_KEYS.has(key)) return null
      const result = await browser.storage.local.get(key)
      return result[key] ?? null
    })

    messenger.onMessage(EVENT.STORAGE_LOCAL_GET_ALL, async () => {
      const all = await browser.storage.local.get()
      for (const protectedKey of PROTECTED_LOCAL_KEYS) {
        delete all[protectedKey]
      }
      return all
    })

    messenger.onMessage(EVENT.STORAGE_LOCAL_SET, async ({ data: { key, value } }) => {
      if (PROTECTED_LOCAL_KEYS.has(key)) return
      await browser.storage.local.set({ [key]: value })
    })

    messenger.onMessage(EVENT.STORAGE_LOCAL_REMOVE, async ({ data: key }) => {
      if (PROTECTED_LOCAL_KEYS.has(key)) return
      await browser.storage.local.remove(key)
    })

    messenger.onMessage(EVENT.STORAGE_LOCAL_CLEAR, async () => {
      const all = await browser.storage.local.get()
      const preserved: Record<string, unknown> = {}
      for (const protectedKey of PROTECTED_LOCAL_KEYS) {
        if (protectedKey in all) preserved[protectedKey] = all[protectedKey]
      }
      await browser.storage.local.clear()
      if (Object.keys(preserved).length > 0) {
        await browser.storage.local.set(preserved)
      }
    })

    messenger.onMessage(EVENT.API_SETTINGS_GET_META, async () => {
      const config = await loadAiApiConfig()
      return {
        provider: config.provider,
        hasApiKey: Boolean(config.apiKey.trim()),
        model: config.model,
        visionModel: config.visionModel
      }
    })

    messenger.onMessage(EVENT.AI_COMPLETION, async ({ data: input }) => {
      return requestAiCompletion({
        messages: input.messages,
        route: input.route,
        tools: input.tools,
        maxTokens: input.maxTokens,
        timeoutMs: input.timeoutMs
      })
    })

    browser.notifications.onClicked.addListener((id) => {
      void focusNotificationTab(id)
    })

    browser.notifications.onButtonClicked.addListener((id) => {
      void focusNotificationTab(id)
    })

    browser.notifications.onClosed.addListener((id) => {
      void popNotificationTab(id)
    })

    browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (
        typeof message === 'object' &&
        message !== null &&
        'action' in message &&
        (message as { action: string }).action === 'getPageContent' &&
        sender.tab?.id != null
      ) {
        browser.tabs
          .sendMessage(sender.tab.id, { action: 'getPageContent' })
          .then(sendResponse)
          .catch(() => sendResponse(null))
        return true
      }
      return false
    })
  }
})
