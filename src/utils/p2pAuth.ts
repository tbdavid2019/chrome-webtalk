export interface P2PAuthProof {
  pubKey: string
  sig: string
}

export interface P2PIdentity {
  pubKey: string
  privateKey: CryptoKey
}

const ECDSA_ALGORITHM: EcKeyGenParams = { name: 'ECDSA', namedCurve: 'P-256' }
const SIGN_ALGORITHM: EcdsaParams = { name: 'ECDSA', hash: 'SHA-256' }
const MAX_PINNED_SENDERS = 500
const MAX_AUTH_FIELD_LENGTH = 512

const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary)
}

const base64ToBytes = (b64: string): Uint8Array => {
  const binary = atob(b64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

export const generateP2PIdentity = async (): Promise<P2PIdentity | null> => {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) return null
  const keyPair = await subtle.generateKey(ECDSA_ALGORITHM, false, ['sign', 'verify'])
  const spki = await subtle.exportKey('spki', keyPair.publicKey)
  return {
    pubKey: bytesToBase64(new Uint8Array(spki)),
    privateKey: keyPair.privateKey
  }
}

export const buildCanonicalAuthPayload = (message: Record<string, unknown>): string | null => {
  const type = message.type
  if (type === 'Text') {
    return JSON.stringify([
      'Text',
      String(message.id ?? ''),
      String(message.userId ?? ''),
      String(message.body ?? ''),
      Number(message.sendTime ?? 0)
    ])
  }
  if (type === 'text') {
    const sender = (message.sender ?? {}) as Record<string, unknown>
    return JSON.stringify([
      'text',
      String(message.id ?? ''),
      String(sender.id ?? ''),
      String(message.body ?? ''),
      Number(message.sentAt ?? 0)
    ])
  }
  if (type === 'Recall') {
    return JSON.stringify([
      'Recall',
      String(message.id ?? ''),
      String(message.userId ?? ''),
      String(message.targetId ?? ''),
      Number(message.sendTime ?? 0)
    ])
  }
  if (type === 'recall') {
    const sender = (message.sender ?? {}) as Record<string, unknown>
    return JSON.stringify([
      'recall',
      String(message.id ?? ''),
      String(sender.id ?? ''),
      String(message.targetId ?? ''),
      Number(message.sentAt ?? 0)
    ])
  }
  return null
}

export const getMessageSenderId = (message: Record<string, unknown>): string | null => {
  if (typeof message.userId === 'string' && message.userId) return message.userId
  const sender = message.sender
  if (sender && typeof sender === 'object' && typeof (sender as Record<string, unknown>).id === 'string') {
    const id = (sender as Record<string, unknown>).id as string
    return id || null
  }
  return null
}

export const isValidAuthProofShape = (value: unknown): value is P2PAuthProof => {
  if (!value || typeof value !== 'object') return false
  const proof = value as Record<string, unknown>
  return (
    typeof proof.pubKey === 'string' &&
    proof.pubKey.length > 0 &&
    proof.pubKey.length <= MAX_AUTH_FIELD_LENGTH &&
    typeof proof.sig === 'string' &&
    proof.sig.length > 0 &&
    proof.sig.length <= MAX_AUTH_FIELD_LENGTH
  )
}

export const signCanonicalPayload = async (
  identity: P2PIdentity,
  canonical: string
): Promise<P2PAuthProof> => {
  const data = new TextEncoder().encode(canonical)
  const signature = await globalThis.crypto.subtle.sign(SIGN_ALGORITHM, identity.privateKey, data)
  return {
    pubKey: identity.pubKey,
    sig: bytesToBase64(new Uint8Array(signature))
  }
}

export const verifyCanonicalPayload = async (
  auth: P2PAuthProof,
  canonical: string
): Promise<boolean> => {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) return false
  try {
    const spki = base64ToBytes(auth.pubKey)
    const sig = base64ToBytes(auth.sig)
    const publicKey = await subtle.importKey('spki', spki as BufferSource, ECDSA_ALGORITHM, false, ['verify'])
    const data = new TextEncoder().encode(canonical)
    return await subtle.verify(SIGN_ALGORITHM, publicKey, sig as BufferSource, data)
  } catch {
    return false
  }
}

export interface SenderVerificationResult {
  accepted: boolean
  reason?: 'invalid_signature' | 'key_mismatch' | 'unsigned_for_pinned_sender'
}

/**
 * Verifies cryptographic authorship using Trust-On-First-Use (TOFU) pinning per sender userId.
 * - Signed message with valid signature matching pinned key (or new senderId): accepted and pinned.
 * - Signed message with invalid signature or mismatched key: rejected.
 * - Unsigned message claiming an already-pinned senderId: rejected (blocks impersonation/downgrade).
 * - Unsigned message from an unpinned senderId: accepted for backwards compatibility with legacy peers.
 */
export const verifyAndPinSender = async (
  pinnedKeys: Map<string, string>,
  senderId: string,
  auth: unknown,
  canonical: string
): Promise<SenderVerificationResult> => {
  const pinnedKey = pinnedKeys.get(senderId)

  if (auth === undefined) {
    if (pinnedKey) {
      return { accepted: false, reason: 'unsigned_for_pinned_sender' }
    }
    return { accepted: true }
  }

  if (!isValidAuthProofShape(auth)) {
    return { accepted: false, reason: 'invalid_signature' }
  }

  if (pinnedKey && pinnedKey !== auth.pubKey) {
    return { accepted: false, reason: 'key_mismatch' }
  }

  const valid = await verifyCanonicalPayload(auth, canonical)
  if (!valid) {
    return { accepted: false, reason: 'invalid_signature' }
  }

  if (!pinnedKey) {
    if (pinnedKeys.size >= MAX_PINNED_SENDERS) {
      const oldest = pinnedKeys.keys().next().value
      if (oldest !== undefined) pinnedKeys.delete(oldest)
    }
    pinnedKeys.set(senderId, auth.pubKey)
  }

  return { accepted: true }
}
