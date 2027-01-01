import { useState, type ChangeEvent, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import { PowerSwitch } from './PowerSwitch'

export function DimmableSwitch({
  on,
  brightness,
  onToggle,
  onSetBrightness,
}: {
  on: boolean
  brightness: number | null
  onToggle: (nextOn: boolean) => Promise<void>
  onSetBrightness: (brightness: number) => Promise<void>
}) {
  const [expanded, setExpanded] = useState(false)
  const [dragValue, setDragValue] = useState<number | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const displayValue = dragValue ?? brightness ?? 100

  const commit = async (value: number) => {
    setDragValue(null)
    if (value === brightness) return
    setPending(true)
    setError(null)
    try {
      await onSetBrightness(value)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to set brightness')
    } finally {
      setPending(false)
    }
  }

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => setDragValue(Number(e.target.value))
  const handleRelease = (e: PointerEvent<HTMLInputElement>) => void commit(Number(e.currentTarget.value))
  const handleKeyUp = (e: KeyboardEvent<HTMLInputElement>) => {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) {
      void commit(Number(e.currentTarget.value))
    }
  }
  const stop = (e: MouseEvent | PointerEvent) => e.stopPropagation()

  return (
    <span className="dimmable-switch">
      <PowerSwitch on={on} onToggle={onToggle} />
      <button
        type="button"
        className="dimmable-switch-expand"
        aria-expanded={expanded}
        aria-label={expanded ? 'Hide brightness slider' : 'Show brightness slider'}
        title={`Brightness: ${Math.round(displayValue)}%`}
        onClick={(e) => {
          e.stopPropagation()
          setExpanded((v) => !v)
        }}
      >
        {Math.round(displayValue)}%
      </button>
      {expanded && (
        <input
          type="range"
          className="dimmable-switch-slider"
          name="dimmable-switch-brightness"
          min={1}
          max={100}
          value={displayValue}
          disabled={pending}
          aria-label="Brightness"
          onClick={stop}
          onPointerDown={stop}
          onChange={handleChange}
          onPointerUp={handleRelease}
          onKeyUp={handleKeyUp}
        />
      )}
      {error && (
        <span className="power-switch-error" role="alert">
          {error}
        </span>
      )}
    </span>
  )
}
