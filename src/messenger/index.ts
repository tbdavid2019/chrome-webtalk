import { EVENT } from '@/constants/event'
import { defineExtensionMessaging } from '@webext-core/messaging'
import type { TextMessage } from '@/domain/ChatRoom'
import type { PlatformAiCompletionRequest, PlatformAiConfigMeta } from '@/platform'
import type { AiCompletionResult } from '@/utils/aiClient'

interface ProtocolMap {
  [EVENT.OPTIONS_PAGE_OPEN]: () => void
  [EVENT.NOTIFICATION_PUSH]: (message: TextMessage) => void
  [EVENT.NOTIFICATION_CLEAR]: (id: string) => void
  [EVENT.STORAGE_LOCAL_GET]: (key: string) => unknown | null
  [EVENT.STORAGE_LOCAL_GET_ALL]: () => Record<string, unknown>
  [EVENT.STORAGE_LOCAL_SET]: (payload: { key: string; value: unknown }) => void
  [EVENT.STORAGE_LOCAL_REMOVE]: (key: string) => void
  [EVENT.STORAGE_LOCAL_CLEAR]: () => void
  [EVENT.AI_COMPLETION]: (input: PlatformAiCompletionRequest) => AiCompletionResult
  [EVENT.API_SETTINGS_GET_META]: () => PlatformAiConfigMeta
}

export const messenger = defineExtensionMessaging<ProtocolMap>()
