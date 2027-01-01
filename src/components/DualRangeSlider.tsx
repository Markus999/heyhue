import { useRef, type PointerEvent as ReactPointerEvent } from 'react'

interface DualRangeSliderProps {
  min: number
  max: number
  step: number
  minGap: number
  lo: number
  hi: number
  onChange: (lo: number, hi: number) => void
}

type Handle = 'lo' | 'hi'

export function DualRangeSlider({ min, max, step, minGap, lo, hi, onChange }: DualRangeSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ pointerId: number; handle: Handle } | null>(null)

  const valueAtClientX = (clientX: number): number => {
    const track = trackRef.current
    if (!track) return min
    const rect = track.getBoundingClientRect()
    const t = rect.width > 0 ? Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) : 0
    const raw = min + t * (max - min)
    return Math.max(min, Math.min(max, Math.round(raw / step) * step))
  }

  const handlePointerDown = (handle: Handle) => (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { pointerId: e.pointerId, handle }
  }

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    const value = valueAtClientX(e.clientX)
    if (drag.handle === 'lo') onChange(Math.min(value, hi - minGap), hi)
    else onChange(lo, Math.max(value, lo + minGap))
  }

  const handlePointerFinish = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) dragRef.current = null
  }

  const loPct = ((lo - min) / (max - min)) * 100
  const hiPct = ((hi - min) / (max - min)) * 100

  return (
    <div className="dual-range-slider" ref={trackRef}>
      <div className="dual-range-track-bg" />
      <div className="dual-range-track-fill" style={{ left: `${loPct}%`, right: `${100 - hiPct}%` }} />
      <div
        className="dual-range-thumb"
        style={{ left: `${loPct}%` }}
        onPointerDown={handlePointerDown('lo')}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerFinish}
        onPointerCancel={handlePointerFinish}
      />
      <div
        className="dual-range-thumb"
        style={{ left: `${hiPct}%` }}
        onPointerDown={handlePointerDown('hi')}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerFinish}
        onPointerCancel={handlePointerFinish}
      />
    </div>
  )
}
