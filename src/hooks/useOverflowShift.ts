import { useEffect, useRef, useState, type RefObject } from 'react'

export function useOverflowShift<T extends HTMLElement>(content: string): { ref: RefObject<T | null>; shiftPx: number } {
  const ref = useRef<T>(null)
  const [shiftPx, setShiftPx] = useState(0)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setShiftPx(Math.max(0, el.scrollWidth - el.clientWidth))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [content])

  return { ref, shiftPx }
}
