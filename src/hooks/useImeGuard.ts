import { useCallback, useRef } from 'react'
import type React from 'react'

const DEFAULT_SAFARI_GRACE_MS = 120

export function useImeGuard(graceMs = DEFAULT_SAFARI_GRACE_MS) {
  const composingRef = useRef(false)
  const lastCompositionEndAtRef = useRef(-Infinity)

  const onCompositionStart = useCallback(() => {
    composingRef.current = true
  }, [])

  const onCompositionEnd = useCallback(() => {
    composingRef.current = false
    lastCompositionEndAtRef.current = Date.now()
  }, [])

  const onBlur = useCallback(() => {
    composingRef.current = false
  }, [])

  const isBlocking = useCallback(
    (nativeEvent?: { isComposing?: boolean; keyCode?: number } | null) =>
      Boolean(
        composingRef.current ||
          nativeEvent?.isComposing ||
          nativeEvent?.keyCode === 229 ||
          Date.now() - lastCompositionEndAtRef.current < graceMs,
      ),
    [graceMs],
  )

  const onFormKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLElement>) => {
      if (event.key === 'Enter' && isBlocking(event.nativeEvent)) {
        const target = event.target as HTMLElement | null
        if (!target || target.tagName !== 'TEXTAREA') {
          event.preventDefault()
        }
      }
    },
    [isBlocking],
  )

  return {
    onCompositionStart,
    onCompositionEnd,
    onBlur,
    isBlocking,
    formProps: {
      onCompositionStart,
      onCompositionEnd,
      onBlur,
      onKeyDown: onFormKeyDown,
    },
  }
}
