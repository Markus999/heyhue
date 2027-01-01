import { useEffect, useRef, type MouseEvent } from 'react'
import { acknowledgeBridgeChanges, type BridgeChangesSummary } from '../api/hueBridgeChanges'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'

interface BridgeChangesOverlayProps {
  bridgeId: string | null
  summary: BridgeChangesSummary | null
  onClose: () => void
}

export function BridgeChangesOverlay({ bridgeId, summary, onClose }: BridgeChangesOverlayProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const open = summary !== null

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

  const handleAcknowledge = async () => {
    if (bridgeId) await acknowledgeBridgeChanges(bridgeId)
    dialogRef.current?.close()
  }

  return (
    <dialog ref={dialogRef} className="form-dialog bridge-overlay" onClick={handleBackdropClick}>
      <h3>What's changed?</h3>

      {summary?.endpointsChanged && (
        <p className="entry-notice">Endpoints have changed! The bridge's own known-resource list is different than last time.</p>
      )}

      {summary && summary.versionChanges.length > 0 && (
        <>
          <p className="field-hint">Firmware changed!</p>
          <div className="entry-list">
            {summary.versionChanges.map((change) => (
              <div key={`${change.deviceId}:${change.observedAt}`} className="entry-item">
                <strong>{change.deviceName ?? change.deviceId}</strong>
                {change.modelId && <span className="entry-label-type"> ({change.modelId})</span>}
                <span className="field-hint"> -- now {change.softwareVersion}, detected {new Date(change.observedAt).toLocaleString()}</span>
              </div>
            ))}
          </div>
        </>
      )}

      <div className="dialog-actions">
        <button type="button" onClick={() => void handleAcknowledge()}>
          Got it
        </button>
      </div>
    </dialog>
  )
}
