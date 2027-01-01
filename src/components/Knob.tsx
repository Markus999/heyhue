import { useRef, type KeyboardEvent, type PointerEvent, type WheelEvent } from 'react'

const SWEEP_START_DEG = -135
const SWEEP_END_DEG = 135
const SWEEP_TOTAL_DEG = SWEEP_END_DEG - SWEEP_START_DEG
const RADIUS = 38
const CENTER = 50
const INDICATOR_RADIUS = RADIUS - 6

const DRAG_PIXELS_FOR_FULL_SWEEP = 160

interface KnobProps {
  label: string
  min: number
  max: number
  step?: number
  value: number
  onChange: (value: number) => void
  defaultValue?: number
  formatValue?: (value: number) => string
  inlineLabel?: string
  disabled?: boolean
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function roundToStep(value: number, step: number, min: number): number {
  return Math.round((value - min) / step) * step + min
}

function valueToAngle(value: number, min: number, max: number): number {
  const t = clamp((value - min) / (max - min), 0, 1)
  return SWEEP_START_DEG + t * SWEEP_TOTAL_DEG
}

function arcPath(startDeg: number, endDeg: number, segments = 32): string {
  let d = ''
  for (let i = 0; i <= segments; i++) {
    const t = startDeg + ((endDeg - startDeg) * i) / segments
    const rad = (t * Math.PI) / 180
    const x = CENTER + RADIUS * Math.sin(rad)
    const y = CENTER - RADIUS * Math.cos(rad)
    d += `${i === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)} `
  }
  return d.trim()
}

const TRACK_PATH = arcPath(SWEEP_START_DEG, SWEEP_END_DEG)

export function Knob({ label, min, max, step = 1, value, onChange, defaultValue, formatValue, inlineLabel, disabled }: KnobProps) {
  const dragRef = useRef<{ pointerId: number; startClientY: number; startValue: number } | null>(null)

  const commit = (next: number) => {
    onChange(clamp(roundToStep(next, step, min), min, max))
  }

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled || e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { pointerId: e.pointerId, startClientY: e.clientY, startValue: value }
  }

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (disabled || !drag || drag.pointerId !== e.pointerId) return
    const sweepPx = e.shiftKey ? DRAG_PIXELS_FOR_FULL_SWEEP * 4 : DRAG_PIXELS_FOR_FULL_SWEEP
    const deltaT = (drag.startClientY - e.clientY) / sweepPx
    commit(drag.startValue + deltaT * (max - min))
  }

  const handlePointerFinish = (e: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== e.pointerId) return
    dragRef.current = null
  }

  const handleWheel = (e: WheelEvent<HTMLDivElement>) => {
    if (disabled) return
    e.preventDefault()
    commit(value + (e.deltaY < 0 ? step : -step) * (e.shiftKey ? 4 : 1))
  }

  const handleDoubleClick = () => {
    if (disabled) return
    if (defaultValue !== undefined) commit(defaultValue)
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return
    const big = step * 10
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') commit(value + step)
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') commit(value - step)
    else if (e.key === 'PageUp') commit(value + big)
    else if (e.key === 'PageDown') commit(value - big)
    else if (e.key === 'Home') commit(min)
    else if (e.key === 'End') commit(max)
    else return
    e.preventDefault()
  }

  const angle = valueToAngle(value, min, max)
  const indicatorRad = (angle * Math.PI) / 180
  const indicatorX = CENTER + INDICATOR_RADIUS * Math.sin(indicatorRad)
  const indicatorY = CENTER - INDICATOR_RADIUS * Math.cos(indicatorRad)
  const displayValue = formatValue ? formatValue(value) : String(Math.round(value * 100) / 100)

  return (
    <div
      className={`knob${disabled ? ' knob-disabled' : ''}`}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={displayValue}
      aria-disabled={disabled || undefined}
      title={
        disabled
          ? `${label}: ${displayValue} (overridden elsewhere right now)`
          : `${label}: ${displayValue} (drag up/down, scroll, or arrow keys -- hold Shift for finer control, double-click to reset)`
      }
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerFinish}
      onPointerCancel={handlePointerFinish}
      onWheel={handleWheel}
      onDoubleClick={handleDoubleClick}
      onKeyDown={handleKeyDown}
    >
      <svg viewBox="0 0 100 100" className="knob-svg" aria-hidden="true">
        <path d={TRACK_PATH} className="knob-track" />
        <path d={arcPath(SWEEP_START_DEG, angle)} className="knob-value-arc" />
        <circle cx={indicatorX} cy={indicatorY} r={3.5} className="knob-indicator" />
      </svg>
      <span className="knob-value">{inlineLabel ? `${inlineLabel} ${displayValue}` : displayValue}</span>
    </div>
  )
}
