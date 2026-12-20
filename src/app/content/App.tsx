import '@webcomponents/custom-elements'
import Header from '@/app/content/views/Header'
import Footer from '@/app/content/views/Footer'
import Main from '@/app/content/views/Main'
import AppButton from '@/app/content/views/AppButton'
import AppMain from '@/app/content/views/AppMain'
import { useRemeshDomain, useRemeshQuery, useRemeshSend } from 'remesh-react'
import ChatRoomDomain from '@/domain/ChatRoom'
import UserInfoDomain from '@/domain/UserInfo'
import Setup from '@/app/content/views/Setup'
import MessageListDomain from '@/domain/MessageList'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { AnimatePresence, MotionConfig } from 'framer-motion'
import { SummaryPanel } from '@/components/SummaryPanel'
import { Toaster } from 'sonner'
import DanmakuContainer from './components/DanmakuContainer'
import DanmakuDomain from '@/domain/Danmaku'
import AppStatusDomain from '@/domain/AppStatus'
import { checkDarkMode, cn, generateRandomAvatar, getRootNode, getSiteInfo, subscribeDarkModeChange } from '@/utils'
import VirtualRoomDomain from '@/domain/VirtualRoom'
import { MAX_AVATAR_SIZE } from '@/constants/config'
import type { MobilePlacement } from '@/app/embed/options'
import { createRandomEmbedUserInfo, shouldAutoCreateEmbedUserInfo } from '@/app/embed/userInfo'
import {
  DEFAULT_DISPLAY_FONT_FAMILY,
  DEFAULT_DISPLAY_FONT_SIZE,
  DISPLAY_FONT_FAMILY_VALUES,
  DISPLAY_FONT_SCALE_VALUES
} from '@/utils/displayTypography'

import type { DockPlacement } from '@/hooks/useFloatingDockOffset'

const OVERLAY_BASE_Z_INDEX = 2147482000

export interface AppProps {
  enableVirtualRoom?: boolean
  enableAi?: boolean
  isEmbed?: boolean
  mobilePlacement?: MobilePlacement
  defaultPlacement?: DockPlacement
}

if (import.meta.env.FIREFOX) {
  window.requestAnimationFrame = window.requestAnimationFrame.bind(window)
}

export default function App({
  enableVirtualRoom = true,
  enableAi = true,
  isEmbed = false,
  mobilePlacement = 'bottom',
  defaultPlacement
}: AppProps) {
  const send = useRemeshSend()

  const chatRoomDomain = useRemeshDomain(ChatRoomDomain())
  const virtualRoomDomain = useRemeshDomain(VirtualRoomDomain())
  const userInfoDomain = useRemeshDomain(UserInfoDomain())
  const messageListDomain = useRemeshDomain(MessageListDomain())
  const danmakuDomain = useRemeshDomain(DanmakuDomain())
  const appStatusDomain = useRemeshDomain(AppStatusDomain())

  const userInfoSetFinished = useRemeshQuery(userInfoDomain.query.UserInfoSetIsFinishedQuery())
  const messageListLoadFinished = useRemeshQuery(messageListDomain.query.LoadIsFinishedQuery())
  const userInfoLoadFinished = useRemeshQuery(userInfoDomain.query.UserInfoLoadIsFinishedQuery())
  const appStatusLoadIsFinished = useRemeshQuery(appStatusDomain.query.StatusLoadIsFinishedQuery())
  const appOpenStatus = useRemeshQuery(appStatusDomain.query.OpenQuery())
  const buttonsHidden = useRemeshQuery(appStatusDomain.query.ButtonsHiddenQuery())
  const chatRoomJoinIsFinished = useRemeshQuery(chatRoomDomain.query.JoinIsFinishedQuery())
  const virtualRoomJoinIsFinished = useRemeshQuery(virtualRoomDomain.query.JoinIsFinishedQuery())
  const userInfo = useRemeshQuery(userInfoDomain.query.UserInfoQuery())
  const notUserInfo = userInfoLoadFinished && !userInfoSetFinished

  const [showSummary, setShowSummary] = useState(false)
  const [topPanel, setTopPanel] = useState<'main' | 'summary' | null>(null)
  const embedInitialStateHandledRef = useRef(false)
  const embedUserInfoInitializedRef = useRef(false)

  useEffect(() => {
    if (
      embedUserInfoInitializedRef.current ||
      !shouldAutoCreateEmbedUserInfo({ isEmbed, userInfoLoadFinished, userInfo })
    ) {
      return
    }

    embedUserInfoInitializedRef.current = true
    let active = true

    void createRandomEmbedUserInfo()
      .then((generatedUserInfo) => {
        if (active) {
          send(userInfoDomain.command.UpdateUserInfoCommand(generatedUserInfo))
        }
      })
      .catch((error) => {
        console.error('[WebTalk] Failed to create an anonymous embed user.', error)
      })

    return () => {
      active = false
    }
  }, [isEmbed, send, userInfo, userInfoDomain, userInfoLoadFinished])

  // Embed widgets must start collapsed even when another WebTalk surface saved an open state.
  // useLayoutEffect prevents the restored state from flashing a half-screen panel before it closes.
  useLayoutEffect(() => {
    if (!isEmbed || !appStatusLoadIsFinished || embedInitialStateHandledRef.current) return
    embedInitialStateHandledRef.current = true
    if (appOpenStatus) {
      send(appStatusDomain.command.UpdateOpenCommand(false))
    }
  }, [appOpenStatus, appStatusDomain, appStatusLoadIsFinished, isEmbed, send])

  const joinRoom = () => {
    send(chatRoomDomain.command.JoinRoomCommand())
    if (enableVirtualRoom) {
      send(virtualRoomDomain.command.JoinRoomCommand())
    }
  }

  const leaveRoom = () => {
    if (chatRoomJoinIsFinished) send(chatRoomDomain.command.LeaveRoomCommand())
    if (enableVirtualRoom && virtualRoomJoinIsFinished) send(virtualRoomDomain.command.LeaveRoomCommand())
  }

  // 🧠 綁定事件：接收「toggle-ai-summary-panel」來顯示／關閉面板
  useEffect(() => {
    if (!enableAi) return
    const handler = () => setShowSummary((prev) => !prev)
    window.addEventListener('toggle-ai-summary-panel', handler)
    return () => window.removeEventListener('toggle-ai-summary-panel', handler)
  }, [enableAi])

  useEffect(() => {
    if (!enableAi) return
    const handler = () => setShowSummary(true)
    window.addEventListener('open-ai-summary-panel', handler)
    return () => window.removeEventListener('open-ai-summary-panel', handler)
  }, [enableAi])

  useEffect(() => {
    if (!enableAi) {
      setShowSummary(false)
      return
    }
    if (!showSummary) {
      return
    }
    setTopPanel('summary')
    if (appOpenStatus) {
      send(appStatusDomain.command.UpdateOpenCommand(false))
    }
  }, [enableAi, showSummary, appOpenStatus, appStatusDomain, send])

  const previousAppOpenStatusRef = useRef(appOpenStatus)

  useEffect(() => {
    const previous = previousAppOpenStatusRef.current
    previousAppOpenStatusRef.current = appOpenStatus

    if (!previous && appOpenStatus && showSummary) {
      setShowSummary(false)
    }
  }, [appOpenStatus, showSummary])

  // 🧠 初始化與同步不同網站使用不同頭像 (Room-specific avatar)
  useEffect(() => {
    if (!userInfoLoadFinished || !userInfo) return

    const handleRoomAvatarInit = async () => {
      let needsUpdate = false
      const updatedUserInfo = {
        ...userInfo,
        roomAvatars: userInfo.roomAvatars ? { ...userInfo.roomAvatars } : {}
      }

      // 1. 初始化欄位
      if (updatedUserInfo.roomAvatarsEnabled === undefined) {
        updatedUserInfo.roomAvatarsEnabled = true
        needsUpdate = true
      }
      if (!updatedUserInfo.globalAvatar) {
        updatedUserInfo.globalAvatar = updatedUserInfo.avatar
        needsUpdate = true
      }
      if (!userInfo.roomAvatars) {
        needsUpdate = true
      }

      if (updatedUserInfo.roomAvatarsEnabled) {
        const hostname = getSiteInfo().hostname
        const currentRoomAvatar = updatedUserInfo.roomAvatars[hostname]

        if (!currentRoomAvatar) {
          // 為該網站生成新頭像
          const newAvatar = await generateRandomAvatar(MAX_AVATAR_SIZE)
          updatedUserInfo.roomAvatars[hostname] = newAvatar
          updatedUserInfo.avatar = newAvatar
          needsUpdate = true
        } else if (updatedUserInfo.avatar !== currentRoomAvatar) {
          updatedUserInfo.avatar = currentRoomAvatar
          needsUpdate = true
        }
      } else {
        // 使用全域預設頭像
        if (updatedUserInfo.avatar !== updatedUserInfo.globalAvatar) {
          updatedUserInfo.avatar = updatedUserInfo.globalAvatar
          needsUpdate = true
        }
      }

      if (needsUpdate) {
        send(userInfoDomain.command.UpdateUserInfoCommand(updatedUserInfo))
      }
    }

    handleRoomAvatarInit()
  }, [userInfoLoadFinished, userInfo, send, userInfoDomain])

  // 🧠 綁定事件：接收「reset-buttons-hidden」來重置按鈕隱藏狀態
  useEffect(() => {
    const handler = () => {
      send(appStatusDomain.command.UpdateButtonsHiddenCommand(false))
    }
    window.addEventListener('reset-buttons-hidden', handler)
    return () => window.removeEventListener('reset-buttons-hidden', handler)
  }, [send, appStatusDomain])

  // 🧠 綁定事件：接收「toggle-buttons-hidden」來切換按鈕隱藏狀態
  useEffect(() => {
    const handler = () => {
      send(appStatusDomain.command.UpdateButtonsHiddenCommand(!buttonsHidden))
    }
    window.addEventListener('toggle-buttons-hidden', handler)
    return () => window.removeEventListener('toggle-buttons-hidden', handler)
  }, [send, appStatusDomain, buttonsHidden])

  useEffect(() => {
    if (messageListLoadFinished) {
      if (userInfoSetFinished) {
        joinRoom()
      } else {
        send(messageListDomain.command.ClearListCommand())
      }
    }
    return () => leaveRoomRef.current()
  }, [userInfoSetFinished, messageListLoadFinished])

  const danmakuContainerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const container = danmakuContainerRef.current
    if (!container) return

    send(danmakuDomain.command.MountCommand(container))

    return () => {
      send(danmakuDomain.command.UnmountCommand())
    }
  }, [danmakuDomain, send])

  const leaveRoomRef = useRef(leaveRoom)
  useEffect(() => {
    leaveRoomRef.current = leaveRoom
  })

  useEffect(() => {
    const handleUnload = () => leaveRoomRef.current()
    window.addEventListener('beforeunload', handleUnload)
    return () => {
      window.removeEventListener('beforeunload', handleUnload)
    }
  }, [])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (showSummary) {
        setShowSummary(false)
      } else if (appOpenStatus) {
        send(appStatusDomain.command.UpdateOpenCommand(false))
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [showSummary, appOpenStatus, appStatusDomain, send])

  const [systemIsDark, setSystemIsDark] = useState(() => checkDarkMode())

  useEffect(() => {
    return subscribeDarkModeChange(setSystemIsDark)
  }, [])

  const themeMode =
    userInfo?.themeMode === 'system'
      ? systemIsDark
        ? 'dark'
        : 'light'
      : (userInfo?.themeMode ?? (systemIsDark ? 'dark' : 'light'))
  const getPanelZIndex = (panel: 'main' | 'summary') =>
    topPanel === panel ? OVERLAY_BASE_Z_INDEX + 1 : OVERLAY_BASE_Z_INDEX
  const displayFontFamily = userInfo?.displayFontFamily ?? DEFAULT_DISPLAY_FONT_FAMILY
  const displayFontSize = userInfo?.displayFontSize ?? DEFAULT_DISPLAY_FONT_SIZE

  // Keep Portal mount root (#root) synced with theme and font tokens for dark-mode Popovers/Autocomplete.
  useEffect(() => {
    const rootNode = getRootNode()
    if (rootNode instanceof HTMLElement) {
      rootNode.classList.toggle('dark', themeMode === 'dark')
      rootNode.classList.toggle('light', themeMode === 'light')
      rootNode.style.setProperty('--font-ui', DISPLAY_FONT_FAMILY_VALUES[displayFontFamily])
      rootNode.style.fontFamily = 'var(--font-ui)'
    }
  }, [themeMode, displayFontFamily])

  const handleContainerKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return
    if (showSummary) {
      setShowSummary(false)
    } else if (appOpenStatus) {
      send(appStatusDomain.command.UpdateOpenCommand(false))
    }
  }

  return (
    <MotionConfig reducedMotion="user">
      <div
        id="app"
        className={cn('contents', themeMode)}
        onKeyDown={handleContainerKeyDown}
        style={
          {
            '--font-ui': DISPLAY_FONT_FAMILY_VALUES[displayFontFamily],
            fontFamily: 'var(--font-ui)',
            zoom: DISPLAY_FONT_SCALE_VALUES[displayFontSize]
          } as CSSProperties
        }
      >
      {appStatusLoadIsFinished && (
        <>
          <AppMain
            zIndex={getPanelZIndex('main')}
            onMouseDown={() => setTopPanel('main')}
            isEmbed={isEmbed}
            mobilePlacement={mobilePlacement}
          >
            <Header />
            <div className="flex size-full min-h-0 flex-1 overflow-hidden">
              <Main key="chat-main" enableAi={enableAi} />
            </div>
            <Footer enableAi={enableAi} isEmbed={isEmbed} />
            {notUserInfo && !isEmbed && <Setup />}
          </AppMain>
        </>
      )}
      <Toaster
        richColors
        theme={themeMode}
        offset="70px"
        visibleToasts={1}
        position="top-center"
      />
      <AnimatePresence>
        {enableAi && showSummary && (
          <SummaryPanel
            key="summary-panel"
            zIndex={getPanelZIndex('summary')}
            onMouseDown={() => setTopPanel('summary')}
            isEmbed={isEmbed}
            mobilePlacement={mobilePlacement}
            onClose={() => setShowSummary(false)}
          />
        )}
      </AnimatePresence>
      {!buttonsHidden && !appOpenStatus && !showSummary && (
        <AppButton enableAi={enableAi} isEmbed={isEmbed} defaultPlacement={defaultPlacement} />
      )}
      <DanmakuContainer ref={danmakuContainerRef} style={{ opacity: userInfo?.danmakuOpacity ?? 0.8 }} />
      </div>
    </MotionConfig>
  )
}
