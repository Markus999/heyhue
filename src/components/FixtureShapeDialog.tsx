import { useEffect, useRef, type MouseEvent } from 'react'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'
import type { FixtureShape } from '../lib/fixtureLayout'

interface FixtureShapeDialogProps {
  open: boolean
  onChoose: (shape: FixtureShape | 'skip') => void
  onClose: () => void
}

export function FixtureShapeDialog({ open, onChoose, onClose }: FixtureShapeDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const choseRef = useRef(false)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const handleClose = () => {
      if (!choseRef.current) onClose()
      choseRef.current = false
    }
    dialog.addEventListener('close', handleClose)
    return () => dialog.removeEventListener('close', handleClose)
  }, [onClose])

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) dialog.close()
  }

  const choose = (shape: FixtureShape | 'skip') => {
    choseRef.current = true
    onChoose(shape)
    dialogRef.current?.close()
  }

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <h3>Which type is this?</h3>
      <p className="field-hint">
        These lights' current placement doesn't clearly look like a line, grid, or rondell -- pick one to straighten them
        out, or keep them exactly where they are.
      </p>
      <div className="dialog-actions">
        <button type="button" onClick={() => choose('skip')}>
          Keep current layout
        </button>
        <button type="button" onClick={() => choose('line')}>
          Line
        </button>
        <button type="button" onClick={() => choose('grid')}>
          Grid
        </button>
        <button type="button" onClick={() => choose('rondell')}>
          Rondell
        </button>
      </div>
    </dialog>
  )
}
