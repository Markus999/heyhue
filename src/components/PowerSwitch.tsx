import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'

export function PowerSwitch({
  on,
  onToggle,
  disabled,
  title,
}: {
  on: boolean
  onToggle: (nextOn: boolean) => Promise<void>
  disabled?: boolean
  title?: string
}) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (error && !dialog.open) dialog.showModal()
    if (!error && dialog.open) dialog.close()
  }, [error])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const onClose = () => setError(null)
    dialog.addEventListener('close', onClose)
    return () => dialog.removeEventListener('close', onClose)
  }, [])

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) dialog.close()
  }

  const handleClick = async (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    if (pending) return
    setPending(true)
    try {
      await onToggle(!on)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to toggle')
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={on ? 'Turn off' : 'Turn on'}
        className={`power-switch${on ? ' on' : ''}`}
        disabled={pending || disabled}
        title={title}
        onClick={handleClick}
      >
        <span className="power-switch-knob" />
      </button>

      <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
        <h3>Couldn't toggle</h3>
        {error && (
          <p role="alert" className="field">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" onClick={() => dialogRef.current?.close()}>
            Close
          </button>
        </div>
      </dialog>
    </>
  )
}
