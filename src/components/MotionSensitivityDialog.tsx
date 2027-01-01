import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'

const SENSITIVITY_LABELS = ['Very low', 'Low', 'Medium', 'High', 'Very high']

export function sensitivityLabel(value: number, max: number): string {
  if (max <= 0) return SENSITIVITY_LABELS[2]
  const index = Math.round((value / max) * (SENSITIVITY_LABELS.length - 1))
  return SENSITIVITY_LABELS[Math.min(SENSITIVITY_LABELS.length - 1, Math.max(0, index))]
}

interface MotionSensitivityDialogProps {
  open: boolean
  initialValue: number
  max: number
  onConfirm: (value: number) => Promise<void>
  onClose: () => void
}

export function MotionSensitivityDialog({ open, initialValue, max, onConfirm, onClose }: MotionSensitivityDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [value, setValue] = useState(initialValue)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const defaultValue = Math.round(max / 2)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      setValue(initialValue)
      setError(null)
      dialog.showModal()
    }
    if (!open && dialog.open) dialog.close()
  }, [open, initialValue])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    dialog.addEventListener('close', onClose)
    return () => dialog.removeEventListener('close', onClose)
  }, [onClose])

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) dialog.close()
  }

  const handleSave = async () => {
    setSaving(true)
    setError(null)
    try {
      await onConfirm(value)
      dialogRef.current?.close()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save')
    } finally {
      setSaving(false)
    }
  }

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <h3>Motion sensitivity</h3>
      <p className="field-hint">
        Move the slider to adjust how easily the motion sensor notices movement. If lights turn on
        more than you'd like, lower the sensitivity.
      </p>

      <div className="field">
        <span>
          <strong>{sensitivityLabel(value, max)}</strong>
          {value === defaultValue ? ' (Default)' : ''}
        </span>
        <input
          type="range"
          name="motion-sensitivity"
          min={0}
          max={max}
          step={1}
          value={value}
          onChange={(e) => setValue(Number(e.target.value))}
        />
        <div className="motion-sensitivity-ticks">
          {SENSITIVITY_LABELS.map((label) => (
            <span key={label}>{label}</span>
          ))}
        </div>
      </div>

      {error && (
        <p role="alert" className="field">
          {error}
        </p>
      )}

      <div className="dialog-actions">
        <button type="button" onClick={() => dialogRef.current?.close()} disabled={saving}>
          Cancel
        </button>
        <button type="button" onClick={() => void handleSave()} disabled={saving}>
          {saving ? 'Saving…' : 'Done'}
        </button>
      </div>
    </dialog>
  )
}
