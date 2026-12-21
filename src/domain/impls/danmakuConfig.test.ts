import assert from 'node:assert/strict'
import test from 'node:test'

import { DANMAKU_DURATION_RANGES, getDanmakuDurationRange } from './danmakuConfig.ts'

test('maps slow, normal, and fast danmaku speeds to duration ranges', () => {
  assert.deepEqual(getDanmakuDurationRange('slow'), DANMAKU_DURATION_RANGES.slow)
  assert.deepEqual(getDanmakuDurationRange('normal'), DANMAKU_DURATION_RANGES.normal)
  assert.deepEqual(getDanmakuDurationRange('fast'), DANMAKU_DURATION_RANGES.fast)
})

test('falls back to normal duration range for unknown or missing speeds', () => {
  assert.deepEqual(getDanmakuDurationRange(undefined), DANMAKU_DURATION_RANGES.normal)
  assert.deepEqual(getDanmakuDurationRange('turbo'), DANMAKU_DURATION_RANGES.normal)
})
