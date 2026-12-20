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

export class Danmaku {
  private container?: Element
  private manager?: Manager<TextMessage>
  private roots = new Map<HTMLElement, Root>()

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
      durationRange: [7000, 10000],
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
    this.container = container
    this.manager!.mount(container)
    this.manager!.startPlaying()
  }

  unmount() {
    if (!this.container) {
      throw new Error('Danmaku not mounted')
    }
    this.unmountAll()
    this.manager!.unmount()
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

  setSpeed(speed: 'slow' | 'normal' | 'fast') {
    if (!this.manager) return
    if (speed === 'slow') {
      // @ts-ignore
      this.manager.durationRange = [12000, 15000]
    } else if (speed === 'fast') {
      // @ts-ignore
      this.manager.durationRange = [4000, 6000]
    } else {
      // @ts-ignore
      this.manager.durationRange = [7000, 10000]
    }
  }
}

export const DanmakuImpl = DanmakuExtern.impl(new Danmaku())
