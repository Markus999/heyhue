import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'

interface FixtureEditDialogProps {
  open: boolean
  fixtureId: string | null
  fixtureName: string
  onClose: () => void
  onRename: (id: string, name: string) => Promise<void>
  onDelete: (id: string) => Promise<void>
}

export function FixtureEditDialog({ open, fixtureId, fixtureName, onClose, onRename, onDelete }: FixtureEditDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState(fixtureName)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  useEffect(() => {
    if (open) {
      // oxlint-disable-next-line react/set-state-in-effect -- resetting for a fresh fixture each time this opens
      setName(fixtureName)
      setSubmitting(false)
      setError(null)
    }
  }, [open, fixtureName])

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
    if (!fixtureId || !name.trim()) return
    setSubmitting(true)
    setError(null)
    try {
      await onRename(fixtureId, name.trim())
      dialogRef.current?.close()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to rename fixture.')
      setSubmitting(false)
    }
  }

  const handleDelete = async () => {
    if (!fixtureId) return
    setSubmitting(true)
    setError(null)
    try {
      await onDelete(fixtureId)
      dialogRef.current?.close()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete fixture.')
      setSubmitting(false)
    }
  }

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <h3>Edit fixture</h3>

      <label className="field">
        <span>Name</span>
        <input
          type="text"
          name="fixture-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          autoFocus
        />
      </label>

      {error && (
        <p role="alert" className="field">
          {error}
        </p>
      )}

      <div className="dialog-actions">
        <button type="button" className="button-danger" onClick={() => void handleDelete()} disabled={submitting}>
          Delete fixture
        </button>
        <button type="button" onClick={() => void handleSave()} disabled={submitting || !name.trim()}>
          {submitting ? 'Saving…' : 'Save'}
        </button>
      </div>
    </dialog>
  )
}
