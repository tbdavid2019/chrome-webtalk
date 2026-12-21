export type DanmakuSpeed = 'slow' | 'normal' | 'fast'

export const DANMAKU_DURATION_RANGES: Record<DanmakuSpeed, [number, number]> = {
  slow: [12000, 15000],
  normal: [7000, 10000],
  fast: [4000, 6000]
}

export const getDanmakuDurationRange = (speed?: string): [number, number] => {
  if (speed === 'slow' || speed === 'normal' || speed === 'fast') {
    return DANMAKU_DURATION_RANGES[speed]
  }
  return DANMAKU_DURATION_RANGES.normal
}
