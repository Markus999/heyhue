import type { CSSProperties } from 'react'
import { useOverflowShift } from '../hooks/useOverflowShift'

export function MarqueeText({ text, className }: { text: string; className?: string }) {
  const { ref, shiftPx } = useOverflowShift<HTMLSpanElement>(text)
  return (
    <span
      ref={ref}
      className={`marquee-text${shiftPx > 0 ? ' marquee-text-overflowing' : ''}${className ? ` ${className}` : ''}`}
      style={{ '--marquee-shift': `-${shiftPx}px` } as CSSProperties}
    >
      <span className="marquee-text-track">{text}</span>
    </span>
  )
}
