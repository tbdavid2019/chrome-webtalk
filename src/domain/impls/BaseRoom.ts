import { Room } from '@rtco/client'
import EventHub from '@resreq/event-hub'
import { JSONR } from '@/utils'
import {
  buildCanonicalAuthPayload,
  generateP2PIdentity,
  getMessageSenderId,
  signCanonicalPayload,
  verifyAndPinSender,
  type P2PIdentity
} from '@/utils/p2pAuth'
import Peer from './Peer'

export interface RoomConfig {
  peer: Peer
  roomId: string
}

export class BaseRoom<M> extends EventHub {
  private static readonly SEND_RETRY_DELAY_MS = 250
  private static readonly MAX_SEND_RETRIES = 4
  readonly peer: Peer
  readonly roomId: string
  readonly peerId: string
  protected room?: Room
  private identityPromise: Promise<P2PIdentity | null>
  private pinnedSenderKeys = new Map<string, string>()
  private sendQueue: Promise<void> = Promise.resolve()

  constructor(config: RoomConfig) {
    super()
    this.peer = config.peer
    this.roomId = config.roomId
    this.peerId = config.peer.id
    this.identityPromise = generateP2PIdentity().catch(() => null)
    this.joinRoom = this.joinRoom.bind(this)
    this.sendMessage = this.sendMessage.bind(this)
    this.onMessage = this.onMessage.bind(this)
    this.onJoinRoom = this.onJoinRoom.bind(this)
    this.onLeaveRoom = this.onLeaveRoom.bind(this)
    this.leaveRoom = this.leaveRoom.bind(this)
    this.onError = this.onError.bind(this)
  }

  private async signOutgoingMessage(message: M): Promise<M> {
    if (!message || typeof message !== 'object') return message
    const record = message as Record<string, unknown>
    const canonical = buildCanonicalAuthPayload(record)
    if (!canonical) return message
    const identity = await this.identityPromise
    if (!identity) return message
    const auth = await signCanonicalPayload(identity, canonical)
    return { ...record, auth } as M
  }

  private enqueueSend(message: M, id?: string | string[]) {
    this.sendQueue = this.sendQueue
      .then(async () => {
        if (!this.room || this.peer.state !== 'ready') {
          this.emit('error', new Error('Connection is not established yet.'))
          return
        }
        const signedMessage = await this.signOutgoingMessage(message)
        const serializedMessage = JSONR.stringify(signedMessage)
        if (!serializedMessage) {
          this.emit('error', new Error('Failed to serialize message'))
          return
        }
        this.sendSerializedMessage(serializedMessage, id)
      })
      .catch((error) => {
        this.emit('error', new Error(`Failed to send message: ${error}`))
      })
  }

  private sendSerializedMessage(serializedMessage: string, id?: string | string[], retryCount = 0) {
    if (!this.room) {
      this.emit('error', new Error('Connection is not established yet.'))
      return
    }

    const recipientIds = id ? (Array.isArray(id) ? id : [id]) : []

    if (recipientIds.length === 0) {
      try {
        this.room.send(serializedMessage)
      } catch (error) {
        this.emit('error', new Error(`Failed to send message: ${error}`))
      }
      return
    }

    recipientIds.forEach((peerId) => {
      try {
        this.room?.send(serializedMessage, peerId)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        const shouldRetry =
          message.includes('Connection is not established yet.') && retryCount < BaseRoom.MAX_SEND_RETRIES

        if (shouldRetry) {
          setTimeout(
            () => {
              this.sendSerializedMessage(serializedMessage, peerId, retryCount + 1)
            },
            BaseRoom.SEND_RETRY_DELAY_MS * (retryCount + 1)
          )
          return
        }

        this.emit('error', new Error(`Failed to send message: ${error}`))
      }
    })
  }

  joinRoom() {
    if (this.room) {
      this.emit('action')
    } else if (this.peer.state === 'ready') {
      this.room = this.peer.join(this.roomId)
      this.emit('action')
    } else {
      this.peer.once('open', () => {
        this.room = this.peer.join(this.roomId)
        this.emit('action')
      })
    }
    return this
  }

  sendMessage(message: M, id?: string | string[]) {
    if (!this.room) {
      this.once('action', () => {
        if (!this.room) {
          this.emit('error', new Error('Connection is not established yet.'))
        } else {
          this.enqueueSend(message, id)
        }
      })
    } else {
      if (this.peer.state !== 'ready') {
        this.emit('error', new Error('Connection is not established yet.'))
        return this
      }
      this.enqueueSend(message, id)
    }
    return this
  }

  onMessage(callback: (message: M) => void) {
    const handleRaw = (raw: string, _transportPeerId?: string) => {
      void (async () => {
        let parsed: M
        try {
          parsed = JSONR.parse(raw) as M
        } catch (error) {
          this.emit('error', new Error(`Failed to parse incoming message: ${error}`))
          return
        }

        if (parsed && typeof parsed === 'object') {
          const record = parsed as Record<string, unknown>
          const canonical = buildCanonicalAuthPayload(record)
          const senderId = getMessageSenderId(record)
          if (canonical && senderId) {
            const verification = await verifyAndPinSender(this.pinnedSenderKeys, senderId, record.auth, canonical)
            if (!verification.accepted) {
              console.warn(`[WebTalk] Dropped unverified P2P message (${verification.reason}) from ${senderId}`)
              return
            }
          }
        }

        callback(parsed)
      })()
    }
    if (!this.room) {
      this.once('action', () => {
        if (!this.room) {
          this.emit('error', new Error('Room not joined'))
        } else {
          this.room.on('message', handleRaw)
        }
      })
    } else {
      this.room.on('message', handleRaw)
    }
    return this
  }

  onJoinRoom(callback: (id: string) => void) {
    if (!this.room) {
      this.once('action', () => {
        if (!this.room) {
          this.emit('error', new Error('Room not joined'))
        } else {
          this.room.on('join', (id) => callback(id))
        }
      })
    } else {
      this.room.on('join', (id) => callback(id))
    }
    return this
  }

  onLeaveRoom(callback: (id: string) => void) {
    if (!this.room) {
      this.once('action', () => {
        if (!this.room) {
          this.emit('error', new Error('Room not joined'))
        } else {
          this.room.on('leave', (id) => callback(id))
        }
      })
    } else {
      this.room.on('leave', (id) => callback(id))
    }
    return this
  }

  leaveRoom() {
    if (!this.room) {
      this.once('action', () => {
        if (!this.room) {
          this.emit('error', new Error('Room not joined'))
        } else {
          this.room.leave()
          this.room = undefined
        }
      })
    } else {
      this.room.leave()
      this.room = undefined
    }
    return this
  }

  onError(callback: (error: Error) => void) {
    this.peer?.on('error', (error) => callback(error))
    this.on('error', (error: Error) => callback(error))
    return this
  }
}
