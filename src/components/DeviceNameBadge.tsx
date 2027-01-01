import type { CSSProperties } from 'react'
import { useOverflowShift } from '../hooks/useOverflowShift'

export function DeviceNameBadge({
  name,
  color,
  textColor,
  glyph,
}: {
  name: string
  color: string | null
  textColor: '#000000' | '#ffffff' | null
  glyph: string
}) {
  const { ref: badgeRef, shiftPx } = useOverflowShift<HTMLSpanElement>(name)

  return (
    <span
      className={`device-name-badge${color ? ' device-name-badge-colored' : ''}${
        shiftPx > 0 ? ' device-name-badge-overflowing' : ''
      }`}
      ref={badgeRef}
      style={
        {
          background: color ?? undefined,
          color: color ? (textColor ?? undefined) : undefined,
          '--device-name-shift': `-${shiftPx}px`,
        } as CSSProperties
      }
    >
      <span className="device-name-badge-track">
        {!color && (
          <span className="device-name-badge-glyph" aria-hidden="true">
            {glyph}
          </span>
        )}
        {name}
      </span>
    </span>
  )
}
