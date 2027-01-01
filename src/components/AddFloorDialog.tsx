import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'

interface AddFloorDialogProps {
  open: boolean
  onClose: () => void
  aboveNumber: number
  belowNumber: number
  onAdd: (direction: 'above' | 'below') => Promise<void>
}

export function AddFloorDialog({ open, onClose, aboveNumber, belowNumber, onAdd }: AddFloorDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [direction, setDirection] = useState<'above' | 'below'>('above')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    dialog.addEventListener('close', onClose)
    return () => dialog.removeEventListener('close', onClose)
  }, [onClose])

  useEffect(() => {
    if (open) {
      // oxlint-disable-next-line react/set-state-in-effect -- resetting the form each time the dialog opens is intentional here
      setDirection('above')
      setError(null)
      setSubmitting(false)
    }
  }, [open])

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) dialog.close()
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setError(null)
    try {
      await onAdd(direction)
      setSubmitting(false)
      dialogRef.current?.close()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add floor')
      setSubmitting(false)
    }
  }

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <form onSubmit={handleSubmit}>
        <h3>Add floor</h3>

        <div className="mode-tabs">
          <button type="button" className={direction === 'above' ? 'active' : undefined} onClick={() => setDirection('above')}>
            Above ({aboveNumber})
          </button>
          <button type="button" className={direction === 'below' ? 'active' : undefined} onClick={() => setDirection('below')}>
            Below ({belowNumber})
          </button>
        </div>

        {error && (
          <p role="alert" className="field">
            {error}
          </p>
        )}

        <div className="dialog-actions">
          <button type="button" onClick={onClose} disabled={submitting}>
            Cancel
          </button>
          <button type="submit" disabled={submitting}>
            {submitting ? 'Adding…' : 'Add'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
