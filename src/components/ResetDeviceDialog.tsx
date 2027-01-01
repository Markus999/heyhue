import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'
import { lookupModel, RESET_METHODS } from '../lib/deviceReset'

interface ResetDeviceDialogProps {
  open: boolean
  deviceName: string
  modelId?: string
  onCancel: () => void
  onConfirm: () => Promise<void>
}

export function ResetDeviceDialog({ open, deviceName, modelId, onCancel, onConfirm }: ResetDeviceDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [step, setStep] = useState<'confirm' | 'instructions'>('confirm')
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
      // oxlint-disable-next-line react/set-state-in-effect -- resetting for a fresh device each time this opens
      setStep('confirm')
      // oxlint-disable-next-line react/set-state-in-effect
      setSubmitting(false)
      // oxlint-disable-next-line react/set-state-in-effect
      setError(null)
    }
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

  const handleConfirm = async () => {
    setSubmitting(true)
    setError(null)
    try {
      await onConfirm()
      setStep('instructions')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to unpair the device.')
    } finally {
      setSubmitting(false)
    }
  }

  const result = lookupModel(modelId ?? '')

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      {step === 'confirm' ? (
        <>
          <h3>Reset device?</h3>
          <p className="field-hint">
            There's no single remote "factory reset" on Hue's own API -- resetting "{deviceName}"
            means unpairing it from the bridge first (deleting the device itself, not just this
            entry, including any other readings it bundles, e.g. a motion sensor's temperature/
            light-level siblings), then putting the hardware itself back into pairing mode by hand.
            Confirming below does the unpair; the next step shows exactly how to do the rest for
            this model.
          </p>

          {error && (
            <p role="alert" className="field">
              {error}
            </p>
          )}

          <div className="dialog-actions">
            <button type="button" onClick={() => dialogRef.current?.close()} disabled={submitting}>
              Cancel
            </button>
            <button type="button" className="button-danger" onClick={() => void handleConfirm()} disabled={submitting}>
              {submitting ? 'Unpairing…' : 'Unpair'}
            </button>
          </div>
        </>
      ) : (
        <>
          <h3>Now reset the hardware itself</h3>
          <p className="field-hint">"{deviceName}" is unpaired. To get it ready to pair again:</p>

          {result ? (
            <>
              <p>
                <strong>{result.family.name}</strong>
                {result.family.note ? ` -- ${result.family.note}` : ''}
              </p>
              <ul>
                {result.methods.map((method) => (
                  <li key={method.id}>
                    <strong>{method.title}</strong> {method.detail}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <>
              <p className="entry-notice entry-notice-neutral">
                Unrecognized or unknown model -- here's every known procedure, try whichever matches
                this device's hardware:
              </p>
              <ul>
                {RESET_METHODS.map((method) => (
                  <li key={method.id}>
                    <strong>{method.title}</strong> {method.detail}
                  </li>
                ))}
              </ul>
            </>
          )}

          <div className="dialog-actions">
            <button type="button" onClick={() => dialogRef.current?.close()}>
              Done
            </button>
          </div>
        </>
      )}
    </dialog>
  )
}
