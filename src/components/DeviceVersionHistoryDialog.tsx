import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { getDeviceVersionHistory, type DeviceVersionHistoryEntry } from '../api/hueDeviceVersionHistory'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'
import { versionClassFor, type DeviceUpdateEntry } from '../lib/deviceUpdates'

interface DeviceVersionHistoryDialogProps {
  open: boolean
  bridgeId: string | null
  deviceId: string | null
  deviceName: string
  updateState: DeviceUpdateEntry['updateState']
  onClose: () => void
}

export function DeviceVersionHistoryDialog({ open, bridgeId, deviceId, deviceName, updateState, onClose }: DeviceVersionHistoryDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [entries, setEntries] = useState<DeviceVersionHistoryEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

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

  useEffect(() => {
    if (!open || !bridgeId || !deviceId) return
    let cancelled = false
    // oxlint-disable-next-line react/set-state-in-effect -- fetching fresh history each time this opens is intentional here
    setLoading(true)
    setError(null)
    getDeviceVersionHistory(bridgeId, deviceId)
      .then((result) => {
        if (!cancelled) setEntries(result)
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load version history.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, bridgeId, deviceId])

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) dialog.close()
  }

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <h3>Version history -- {deviceName}</h3>

      {loading && <p role="status">Loading…</p>}
      {error && (
        <p role="alert" className="field">
          {error}
        </p>
      )}
      {!loading && !error && entries.length === 0 && (
        <p className="field-hint">
          No history recorded yet -- this fills in passively the next time any page fetches this bridge's device list.
        </p>
      )}
      {!loading && entries.length > 0 && (
        <div className="entry-list">
          {[...entries].reverse().map((entry, i) => (
            <div key={entry.observedAt} className="entry-item">
              <strong className={i === 0 ? versionClassFor(updateState) : undefined}>{entry.softwareVersion}</strong>
              <span className="field-hint"> -- detected {new Date(entry.observedAt).toLocaleString()}</span>
            </div>
          ))}
        </div>
      )}

      <div className="dialog-actions">
        <button type="button" onClick={() => dialogRef.current?.close()}>
          Close
        </button>
      </div>
    </dialog>
  )
}
