import { useEffect, useRef, type MouseEvent } from 'react'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'

interface ForgetBridgeDialogProps {
  open: boolean
  bridgeIp: string
  onCancel: () => void
  onConfirm: () => void
}

export function ForgetBridgeDialog({ open, bridgeIp, onCancel, onConfirm }: ForgetBridgeDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    dialog.addEventListener('close', onCancel)
    return () => dialog.removeEventListener('close', onCancel)
  }, [onCancel])

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) dialog.close()
  }

  const handleConfirm = () => {
    onConfirm()
    dialogRef.current?.close()
  }

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <h3>Forget bridge?</h3>
      <p className="field-hint">
        Forget bridge <code>{bridgeIp}</code>? You'll need to pair again to reconnect locally.
      </p>

      <div className="dialog-actions">
        <button type="button" onClick={() => dialogRef.current?.close()}>
          Cancel
        </button>
        <button type="button" className="button-danger" onClick={handleConfirm}>
          Forget
        </button>
      </div>
    </dialog>
  )
}
