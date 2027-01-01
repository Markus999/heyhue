import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'

interface DeleteBridgeRoomDialogProps {
  open: boolean
  roomName: string
  onClose: () => void
  onDeleteFromBridge: () => Promise<void>
}

export function DeleteBridgeRoomDialog({ open, roomName, onClose, onDeleteFromBridge }: DeleteBridgeRoomDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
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
      // oxlint-disable-next-line react/set-state-in-effect -- resetting for a fresh room each time this opens
      setSubmitting(false)
      setError(null)
    }
  }, [open])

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

  const handleDeleteFromBridge = async () => {
    setSubmitting(true)
    setError(null)
    try {
      await onDeleteFromBridge()
      dialogRef.current?.close()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete the room on the bridge.')
      setSubmitting(false)
    }
  }

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <h3>Also delete on the bridge?</h3>
      <p className="field-hint">
        "{roomName}" has been removed from this canvas. Should it also be deleted as a room on the
        Hue bridge itself (and so from the official Hue app)? Its devices stay on the bridge either
        way, just unassigned from any room if you delete it there too.
      </p>

      {error && (
        <p role="alert" className="field">
          {error}
        </p>
      )}

      <div className="dialog-actions">
        <button type="button" onClick={() => dialogRef.current?.close()} disabled={submitting}>
          Keep on bridge
        </button>
        <button type="button" className="button-danger" onClick={() => void handleDeleteFromBridge()} disabled={submitting}>
          {submitting ? 'Deleting…' : 'Also delete on bridge'}
        </button>
      </div>
    </dialog>
  )
}
