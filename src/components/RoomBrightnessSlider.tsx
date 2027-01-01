import { useState, type ChangeEvent, type KeyboardEvent, type PointerEvent } from 'react'

export function RoomBrightnessSlider({
  brightness,
  onSetBrightness,
}: {
  brightness: number | null
  onSetBrightness: (brightness: number) => Promise<void>
}) {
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

  return (
    <label className="field">
      <span>Brightness ({Math.round(displayValue)}%)</span>
      <input
        type="range"
        name="room-brightness"
        min={1}
        max={100}
        value={displayValue}
        disabled={pending}
        onChange={handleChange}
        onPointerUp={handleRelease}
        onKeyUp={handleKeyUp}
      />
      {error && (
        <span className="power-switch-error" role="alert">
          {error}
        </span>
      )}
    </label>
  )
}
