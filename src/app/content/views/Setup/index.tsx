import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/Avatar'
import { MAX_AVATAR_SIZE } from '@/constants/config'
import MessageListDomain, { Message, MessageType } from '@/domain/MessageList'
import UserInfoDomain, { UserInfo } from '@/domain/UserInfo'
import { generateRandomAvatar } from '@/utils'
import { UserIcon, RefreshCwIcon, SparklesIcon } from 'lucide-react'
import { nanoid } from 'nanoid'
import { FC, useEffect, useState, useRef } from 'react'
import { useRemeshDomain, useRemeshSend } from 'remesh-react'
import { Button } from '@/components/ui/Button'
import BlurFade from '@/components/magicui/BlurFade'
import { Input } from '@/components/ui/Input'
import { useImeGuard } from '@/hooks/useImeGuard'

const WELCOME_MESSAGES = [
  '嗨，歡迎來到這個網頁聊天室',
  '你可以和同一個網站的訪客即時討論',
  '也能切換 AI 摘要快速整理本頁重點',
  '輸入暱稱後就能立即開始'
]

const generateUserInfo = async (): Promise<UserInfo> => {
  return {
    id: nanoid(),
    name: '',
    avatar: await generateRandomAvatar(MAX_AVATAR_SIZE),
    createTime: Date.now(),
    language: 'auto',
    compatibilityMode: 'legacy',
    themeMode: 'system',
    developerMode: false,
    bannedUserIds: [],
    hideAllAiMessages: false,
    danmakuEnabled: true,
    notificationEnabled: true,
    notificationType: 'all'
  }
}

const createWelcomeMessage = (userInfo: UserInfo, body: string, isLast: boolean): Message => {
  const { name: username, avatar: userAvatar, id: userId } = userInfo
  return {
    id: nanoid(),
    body,
    sendTime: Date.now(),
    receiveTime: Date.now(),
    type: MessageType.Normal,
    userId,
    username: username || 'WebTalk',
    userAvatar,
    likeUsers: isLast ? [{ userId, username: username || 'WebTalk', userAvatar }] : [],
    hateUsers: [],
    atUsers: []
  }
}

const Setup: FC = () => {
  const ime = useImeGuard()
  const send = useRemeshSend()
  const userInfoDomain = useRemeshDomain(UserInfoDomain())
  const messageListDomain = useRemeshDomain(MessageListDomain())

  const [userInfo, setUserInfo] = useState<UserInfo>()
  const [errorHint, setErrorHint] = useState('')
  const isEditedRef = useRef(false)
  const canStart = Boolean(userInfo?.name.trim())

  const handleSetup = () => {
    if (ime.isBlocking()) return
    if (!userInfo || !userInfo.name.trim()) {
      setErrorHint('請先輸入暱稱再開始聊天')
      return
    }
    setErrorHint('')
    send(messageListDomain.command.ClearListCommand())
    send(userInfoDomain.command.UpdateUserInfoCommand({ ...userInfo, name: userInfo.name.trim() }))
  }

  const handleNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    isEditedRef.current = true
    setErrorHint('')
    setUserInfo((prev) => (prev ? { ...prev, name: e.target.value } : undefined))
  }

  const handleRandomizeAvatar = async () => {
    isEditedRef.current = true
    const newAvatar = await generateRandomAvatar(MAX_AVATAR_SIZE)
    setUserInfo((prev) => (prev ? { ...prev, avatar: newAvatar } : undefined))
  }

  useEffect(() => {
    let active = true
    let index = 0
    const timers: number[] = []

    const pushNext = async () => {
      if (!active || index >= WELCOME_MESSAGES.length) return
      const body = WELCOME_MESSAGES[index]
      const isLast = index === WELCOME_MESSAGES.length - 1
      index += 1
      const randomUser = await generateUserInfo()
      if (!active) return
      if (!isEditedRef.current && index === 1) {
        setUserInfo(randomUser)
      }
      send(messageListDomain.command.CreateItemCommand(createWelcomeMessage(randomUser, body, isLast)))
      if (index < WELCOME_MESSAGES.length) {
        timers.push(window.setTimeout(() => void pushNext(), 1600))
      }
    }

    void pushNext()
    return () => {
      active = false
      timers.forEach((id) => window.clearTimeout(id))
      send(messageListDomain.command.ClearListCommand())
    }
  }, [messageListDomain, send])

  return (
    <div
      className="absolute inset-0 z-50 flex bg-background/95 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="首次使用設定"
    >
      <form
        {...ime.formProps}
        className="m-auto flex flex-col items-center justify-center gap-y-5 px-6 pb-20"
        onSubmit={(event) => {
          event.preventDefault()
          handleSetup()
        }}
      >
        <button
          type="button"
          className="relative group cursor-pointer rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          onClick={() => void handleRandomizeAvatar()}
          aria-label="隨機更換頭像"
          title="隨機更換頭像"
        >
          <BlurFade key={userInfo?.avatar} inView>
            <Avatar className="size-20 border-2 border-primary dark:border-saffron shadow-xs transition-transform hover:scale-105 rounded-full">
              <AvatarImage src={userInfo?.avatar} className="size-full" alt="目前頭像" />
              <AvatarFallback>
                <UserIcon size={24} className="text-muted-foreground" />
              </AvatarFallback>
            </Avatar>
          </BlurFade>
          <span className="absolute -bottom-1 -right-1 flex size-6 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-xs pointer-events-none group-hover:scale-105 transition-transform">
            <RefreshCwIcon size={12} strokeWidth={1.8} />
          </span>
        </button>

        <div className="flex flex-col items-center gap-y-2">
          <div className="flex items-center gap-x-2 w-64 rounded-xl border border-input bg-card px-3 py-1.5 shadow-2xs focus-within:ring-2 focus-within:ring-ring">
            <span className="text-sm font-semibold text-muted-foreground" aria-hidden="true">
              @
            </span>
            <Input
              type="text"
              value={userInfo?.name || ''}
              onChange={handleNameChange}
              placeholder="輸入你的暱稱..."
              aria-label="暱稱"
              aria-invalid={Boolean(errorHint)}
              className="border-0 shadow-none bg-transparent p-0 text-foreground font-medium focus-visible:ring-0 text-sm"
              maxLength={20}
            />
          </div>
          {errorHint ? (
            <p role="alert" className="text-xs font-medium text-destructive">
              {errorHint}
            </p>
          ) : (
            <p className="flex items-center gap-1 text-xs text-muted-foreground font-medium">
              <SparklesIcon size={12} strokeWidth={1.8} className="text-primary shrink-0" aria-hidden="true" />
              <span>點擊頭像可以隨機更換</span>
            </p>
          )}
        </div>

        <Button
          type="submit"
          disabled={!canStart}
          className="h-9 rounded-xl border-[1.5px] border-primary bg-primary px-6 text-sm font-bold text-primary-foreground shadow-xs transition-colors hover:bg-primary/90 disabled:opacity-50"
        >
          開始聊天
        </Button>
      </form>
    </div>
  )
}

Setup.displayName = 'Setup'

export default Setup
