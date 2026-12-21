import { DanmakuExtern } from '@/domain/externs/Danmaku'

import { TextMessage } from '@/domain/ChatRoom'
import { createElement } from 'react'
import DanmakuMessage from '@/app/content/components/DanmakuMessage'
import { createRoot, type Root } from 'react-dom/client'
import { create, Manager } from 'danmu'
import { LocalStorageImpl } from './Storage'
import { AppStatus } from '../AppStatus'
import { APP_STATUS_STORAGE_KEY } from '@/constants/config'
import { EVENT } from '@/constants/event'
import { DANMAKU_DURATION_RANGES, getDanmakuDurationRange, type DanmakuSpeed } from './danmakuConfig'

export class Danmaku {
  private container?: HTMLElement
  private manager?: Manager<TextMessage>
  private roots = new Map<HTMLElement, Root>()
  private resizeObserver?: ResizeObserver

  private unmountNode(node: HTMLElement | null) {
    if (!node) return
    const root = this.roots.get(node)
    if (root) {
      this.roots.delete(node)
      root.unmount()
    }
  }

  private unmountAll() {
    for (const root of this.roots.values()) {
      root.unmount()
    }
    this.roots.clear()
  }

  constructor() {
    this.manager = create<TextMessage>({
      durationRange: DANMAKU_DURATION_RANGES.normal,
      plugin: {
        $createNode: (manager) => {
          if (!manager.node) return
          const node = manager.node
          this.unmountNode(node)
          const root = createRoot(node)
          this.roots.set(node, root)
          root.render(
            createElement(DanmakuMessage, {
              data: manager.data,
              onClick: async () => {
                const appStatus = await LocalStorageImpl.value.get<AppStatus>(APP_STATUS_STORAGE_KEY)
                LocalStorageImpl.value.set<AppStatus>(APP_STATUS_STORAGE_KEY, { ...appStatus!, open: true, unread: 0 })
                dispatchEvent(new CustomEvent(EVENT.APP_OPEN))
              },
              onMouseEnter: () => manager.pause(),
              onMouseLeave: () => manager.resume()
            })
          )
        },
        $destroyed: (danmaku) => {
          this.unmountNode(danmaku.node)
        }
      }
    })
  }

  mount(container: HTMLElement) {
    this.resizeObserver?.disconnect()
    this.resizeObserver = undefined
    this.container = container
    this.manager!.mount(container)
    this.manager!.startPlaying()

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        if (!this.manager || !this.container) return
        const styles = getComputedStyle(this.container)
        const width = Number(styles.width.replace('px', ''))
        const height = Number(styles.height.replace('px', ''))
        if (
          Number.isFinite(width) &&
          Number.isFinite(height) &&
          (width !== this.manager.container.width || height !== this.manager.container.height)
        ) {
          this.manager.format()
        }
      })
      this.resizeObserver.observe(container)
    }
  }

  unmount() {
    if (!this.container) {
      throw new Error('Danmaku not mounted')
    }
    this.resizeObserver?.disconnect()
    this.resizeObserver = undefined
    this.unmountAll()
    this.manager!.stopPlaying()
    this.manager!.unmount()
    this.container = undefined
  }

  push(message: TextMessage) {
    if (!this.container) {
      throw new Error('Danmaku not mounted')
    }
    this.manager!.push(message)
  }

  unshift(message: TextMessage) {
    if (!this.container) {
      throw new Error('Danmaku not mounted')
    }
    this.manager!.unshift(message)
  }

  clear() {
    if (!this.container) {
      throw new Error('Danmaku not mounted')
    }
    this.unmountAll()
    this.manager!.clear()
  }

  setSpeed(speed: DanmakuSpeed) {
    if (!this.manager) return
    this.manager.setDurationRange(getDanmakuDurationRange(speed))
  }
}

export const DanmakuImpl = DanmakuExtern.impl(new Danmaku())
