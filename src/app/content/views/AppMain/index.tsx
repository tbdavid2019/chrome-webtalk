import { type ReactNode, type FC, useEffect, useState } from 'react'
import useResizable from '@/hooks/useResizable'
import { motion, AnimatePresence } from 'framer-motion'
import AppStatusDomain from '@/domain/AppStatus'
import { useRemeshDomain, useRemeshQuery } from 'remesh-react'
import { cn } from '@/utils'
import type { MobilePlacement } from '@/app/embed/options'
import { resolvePanelSizeStyle } from './panelStyle'

export interface AppMainProps {
  children?: ReactNode
  className?: string
  zIndex?: number
  onMouseDown?: React.MouseEventHandler<HTMLDivElement>
  isEmbed?: boolean
  mobilePlacement?: MobilePlacement
}

const AppMain: FC<AppMainProps> = ({
  children,
  className,
  zIndex,
  onMouseDown,
  isEmbed = false,
  mobilePlacement = 'bottom'
}) => {
  const appStatusDomain = useRemeshDomain(AppStatusDomain())
  const appOpenStatus = useRemeshQuery(appStatusDomain.query.OpenQuery())

  // 使用 useResizable 來實現可調整寬度的側邊欄
  const { size, setRef } = useResizable({
    initSize: 440, // 初始寬度
    maxSize: 860, // 最大寬度
    minSize: 380, // 最小寬度
    direction: 'left' // 向左調整大小
  })
  const [isMobile, setIsMobile] = useState(() => window.matchMedia('(max-width: 639px)').matches)

  useEffect(() => {
    const mediaQuery = window.matchMedia('(max-width: 639px)')
    const handleChange = () => setIsMobile(mediaQuery.matches)
    handleChange()
    mediaQuery.addEventListener('change', handleChange)
    return () => mediaQuery.removeEventListener('change', handleChange)
  }, [])

  const panelSizeStyle = resolvePanelSizeStyle(size, isEmbed, isMobile, mobilePlacement)

  return (
    <AnimatePresence>
      {appOpenStatus && (
        <motion.div
          initial={{ opacity: 0, x: '100%' }}
          animate={{ opacity: 1, x: '0%' }}
          exit={{ opacity: 0, x: '100%' }}
          transition={{ duration: 0.3, ease: 'easeInOut' }}
          style={{
            zIndex: zIndex,
            ...panelSizeStyle
          }}
          role="dialog"
          aria-label="WebTalk 聊天面板"
          className={cn(
            'fixed top-0 right-0 z-infinity h-full min-w-0 grid grid-cols-[minmax(0,1fr)] grid-rows-[auto_1fr_auto] border-l-2 border-primary dark:border-border bg-background font-sans text-foreground shadow-[-12px_0_36px_rgba(23,50,77,0.16)] dark:shadow-[-12px_0_40px_rgba(0,0,0,0.55)] overflow-hidden max-w-full',
            className
          )}
          onMouseDown={onMouseDown}
        >
          {children}
          {!(isEmbed && isMobile) && (
            <div
              ref={setRef}
              className="absolute inset-y-0 -left-0.5 z-infinity w-1 cursor-ew-resize bg-primary/20 opacity-0 transition-opacity hover:opacity-100"
            ></div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  )
}

AppMain.displayName = 'AppMain'

export default AppMain
