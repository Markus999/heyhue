import { useEffect, useRef, useState } from 'react'

const UPDATE_INTERVAL_MS = 500

export function FpsCounter() {
  const [fps, setFps] = useState<number | null>(null)
  const frameCountRef = useRef(0)
  const windowStartRef = useRef(0)

  useEffect(() => {
    let rafId: number
    const tick = (now: number) => {
      if (windowStartRef.current === 0) windowStartRef.current = now
      frameCountRef.current++
      const elapsed = now - windowStartRef.current
      if (elapsed >= UPDATE_INTERVAL_MS) {
        setFps(Math.round((frameCountRef.current * 1000) / elapsed))
        frameCountRef.current = 0
        windowStartRef.current = now
      }
      rafId = requestAnimationFrame(tick)
    }
    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [])

  return (
    <span className="bridge-button fps-counter" data-help-key="toolbar-fps">
      {fps === null ? (
        '…'
      ) : (
        <>
          {fps} <span className="toolbar-badge-unit">fps</span>
        </>
      )}
    </span>
  )
}
