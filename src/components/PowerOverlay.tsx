import { useEffect, useRef, type MouseEvent } from 'react'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'
import { PowerConsumptionBox } from './PowerConsumptionBox'

interface PowerOverlayProps {
  open: boolean
  onClose: () => void
  lights: Record<string, unknown> | undefined
  bridgeModelId: string | undefined
}

export function PowerOverlay({ open, onClose, lights, bridgeModelId }: PowerOverlayProps) {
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
    dialog.addEventListener('close', onClose)
    return () => dialog.removeEventListener('close', onClose)
  }, [onClose])

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) dialog.close()
  }

  return (
    <dialog ref={dialogRef} className="form-dialog bridge-overlay" onClick={handleBackdropClick}>
      <h3>Power consumption</h3>

      <PowerConsumptionBox lights={lights} bridgeModelId={bridgeModelId} />

      <p className="power-footnote">*Estimated draw, dimming is accounted for</p>

      <div className="dialog-actions">
        <button type="button" onClick={() => dialogRef.current?.close()}>
          Close
        </button>
      </div>
    </dialog>
  )
}
