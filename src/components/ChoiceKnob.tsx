import type { KeyboardEvent, WheelEvent } from 'react'

const SWEEP_START_DEG = -135
const SWEEP_END_DEG = 135
const RADIUS = 38
const CENTER = 50
const INDICATOR_RADIUS = RADIUS - 6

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

interface ChoiceKnobProps<T> {
  label: string
  options: readonly T[]
  value: T
  onChange: (value: T) => void
  formatOption?: (option: T) => string
  disabled?: boolean
}

export function ChoiceKnob<T>({ label, options, value, onChange, formatOption, disabled }: ChoiceKnobProps<T>) {
  const index = Math.max(0, options.indexOf(value))
  const lastIndex = options.length - 1

  const setIndex = (next: number) => onChange(options[Math.min(lastIndex, Math.max(0, next))])
  const cycle = (delta: number) => onChange(options[(index + delta + options.length) % options.length])

  const handleClick = () => {
    if (!disabled) cycle(1)
  }

  const handleWheel = (e: WheelEvent<HTMLDivElement>) => {
    if (disabled) return
    e.preventDefault()
    cycle(e.deltaY < 0 ? 1 : -1)
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') cycle(1)
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') cycle(-1)
    else if (e.key === 'Home') setIndex(0)
    else if (e.key === 'End') setIndex(lastIndex)
    else if (e.key === 'Enter' || e.key === ' ') cycle(1)
    else return
    e.preventDefault()
  }

  const angle = lastIndex > 0 ? SWEEP_START_DEG + (index / lastIndex) * (SWEEP_END_DEG - SWEEP_START_DEG) : SWEEP_START_DEG
  const indicatorRad = (angle * Math.PI) / 180
  const indicatorX = CENTER + INDICATOR_RADIUS * Math.sin(indicatorRad)
  const indicatorY = CENTER - INDICATOR_RADIUS * Math.cos(indicatorRad)
  const displayValue = formatOption ? formatOption(value) : String(value)

  return (
    <div
      className={`knob choice-knob${disabled ? ' knob-disabled' : ''}`}
      role="radio"
      aria-checked={true}
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-valuetext={displayValue}
      aria-disabled={disabled || undefined}
      title={
        disabled
          ? `${label}: ${displayValue} (not applicable right now)`
          : `${label}: ${displayValue} (click, scroll, or arrow keys to step through -- Home/End jump to the first/last)`
      }
      onClick={handleClick}
      onWheel={handleWheel}
      onKeyDown={handleKeyDown}
    >
      <svg viewBox="0 0 100 100" className="knob-svg" aria-hidden="true">
        <path d={TRACK_PATH} className="knob-track" />
        <path d={arcPath(SWEEP_START_DEG, angle)} className="knob-value-arc" />
        <circle cx={indicatorX} cy={indicatorY} r={3.5} className="knob-indicator" />
      </svg>
      <span className="knob-value">{displayValue}</span>
    </div>
  )
}
