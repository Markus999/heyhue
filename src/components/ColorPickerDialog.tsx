import { useEffect, useRef, type MouseEvent } from 'react'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'
import { ColorModePicker, type RgbColor } from './ColorModePicker'

export function ColorPickerDialog({
  label,
  color,
  onChange,
  onClose,
  ctRange,
}: {
  label: string
  color: RgbColor
  onChange: (color: RgbColor) => void
  onClose: () => void
  ctRange?: { min: number; max: number }
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    dialogRef.current?.showModal()
  }, [])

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
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <h3>{label}</h3>
      <ColorModePicker color={color} onChange={onChange} ctRange={ctRange} />
      <div className="dialog-actions">
        <button type="button" onClick={() => dialogRef.current?.close()}>
          Done
        </button>
      </div>
    </dialog>
  )
}
