import { useCallback, useRef } from 'react'

export function useUnreachableBlinkDelay(): (deviceId: string) => number {
  const unreachableBlinkDelayRef = useRef<Map<string, number>>(new Map())
  return useCallback((deviceId: string): number => {
    const map = unreachableBlinkDelayRef.current
    let delay = map.get(deviceId)
    if (delay === undefined) {
      delay = Date.now() % 1000
      map.set(deviceId, delay)
    }
    return delay
  }, [])
}
