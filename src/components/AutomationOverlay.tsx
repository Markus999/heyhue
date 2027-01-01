import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { SERVER_URL } from '../api/hueRemote'
import { withPairingToken } from '../lib/pairingAuth'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'

export function AutomationOverlay() {
  const [message, setMessage] = useState<string | null>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const source = new EventSource(withPairingToken(`${SERVER_URL}/local/automation-overlay-stream`))
    source.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data)
        setMessage(data.message)
      } catch {
      }
    }
    return () => source.close()
  }, [])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog || message === null) return
    if (!dialog.open) dialog.showModal()
  }, [message])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const handleNativeClose = () => setMessage(null)
    dialog.addEventListener('close', handleNativeClose)
    return () => dialog.removeEventListener('close', handleNativeClose)
  }, [])

  const handleClose = () => dialogRef.current?.close()

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) handleClose()
  }

  return (
    <dialog ref={dialogRef} className="form-dialog automation-overlay" onClick={handleBackdropClick}>
      <h3>Automation</h3>
      <p className="automation-overlay-message">{message}</p>
      <div className="dialog-actions">
        <button type="button" onClick={handleClose}>
          Close
        </button>
      </div>
    </dialog>
  )
}
