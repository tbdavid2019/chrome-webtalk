import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildCanonicalAuthPayload,
  generateP2PIdentity,
  signCanonicalPayload,
  verifyAndPinSender
} from './p2pAuth.ts'

test('accepts validly signed message and pins sender key on first use', async () => {
  const alice = await generateP2PIdentity()
  assert.ok(alice)
  const msg = { type: 'Text', id: 'm1', userId: 'alice', body: 'hello', sendTime: 1000 }
  const canonical = buildCanonicalAuthPayload(msg)
  assert.ok(canonical)
  const auth = await signCanonicalPayload(alice, canonical)

  const pinned = new Map<string, string>()
  const result = await verifyAndPinSender(pinned, 'alice', auth, canonical)
  assert.equal(result.accepted, true)
  assert.equal(pinned.get('alice'), alice.pubKey)
})

test('rejects impersonation and unsigned downgrade for a pinned sender', async () => {
  const alice = await generateP2PIdentity()
  const mallory = await generateP2PIdentity()
  assert.ok(alice && mallory)
  const pinned = new Map<string, string>()

  const msg1 = { type: 'Text', id: 'm1', userId: 'alice', body: 'hi', sendTime: 1000 }
  const canonical1 = buildCanonicalAuthPayload(msg1)!
  const auth1 = await signCanonicalPayload(alice, canonical1)
  assert.equal((await verifyAndPinSender(pinned, 'alice', auth1, canonical1)).accepted, true)

  // Spoofed recall signed by mallory claiming to be alice
  const spoofRecall = { type: 'Recall', id: 'r1', userId: 'alice', targetId: 'm1', sendTime: 1001 }
  const spoofCanonical = buildCanonicalAuthPayload(spoofRecall)!
  const spoofAuth = await signCanonicalPayload(mallory, spoofCanonical)
  const mismatchResult = await verifyAndPinSender(pinned, 'alice', spoofAuth, spoofCanonical)
  assert.equal(mismatchResult.accepted, false)
  assert.equal(mismatchResult.reason, 'key_mismatch')

  // Unsigned recall claiming to be alice
  const unsignedResult = await verifyAndPinSender(pinned, 'alice', undefined, spoofCanonical)
  assert.equal(unsignedResult.accepted, false)
  assert.equal(unsignedResult.reason, 'unsigned_for_pinned_sender')
})

test('rejects tampered message body with copied signature', async () => {
  const alice = await generateP2PIdentity()
  assert.ok(alice)
  const original = { type: 'Text', id: 'm1', userId: 'alice', body: 'original', sendTime: 1000 }
  const tampered = { type: 'Text', id: 'm1', userId: 'alice', body: 'tampered', sendTime: 1000 }
  const auth = await signCanonicalPayload(alice, buildCanonicalAuthPayload(original)!)

  const pinned = new Map<string, string>()
  const result = await verifyAndPinSender(pinned, 'alice', auth, buildCanonicalAuthPayload(tampered)!)
  assert.equal(result.accepted, false)
  assert.equal(result.reason, 'invalid_signature')
})

test('allows unsigned message from unpinned legacy peer', async () => {
  const pinned = new Map<string, string>()
  const msg = { type: 'Text', id: 'm1', userId: 'legacy-user', body: 'hi', sendTime: 1000 }
  const result = await verifyAndPinSender(pinned, 'legacy-user', undefined, buildCanonicalAuthPayload(msg)!)
  assert.equal(result.accepted, true)
})
