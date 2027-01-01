import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react'
import { getQueueSnapshot, type BridgeQueueSnapshot } from '../api/hueBridge'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'

const POLL_INTERVAL_MS = 1000

const BUSY_THRESHOLD = 3

export function QueueCounter({ bridgeIp }: { bridgeIp: string | null }) {
  const [snapshot, setSnapshot] = useState<BridgeQueueSnapshot | null>(null)
  const [open, setOpen] = useState(false)
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    if (!bridgeIp) {
      // oxlint-disable-next-line react/set-state-in-effect -- resetting to null when there's no local bridgeIp is intentional here
      setSnapshot(null)
      return
    }
    let cancelled = false
    const poll = () => {
      getQueueSnapshot(bridgeIp)
        .then((s) => {
          if (!cancelled) setSnapshot(s)
        })
        .catch(() => {
        })
    }
    poll()
    const interval = setInterval(poll, POLL_INTERVAL_MS)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [bridgeIp])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  const attachDialog = useCallback((node: HTMLDialogElement | null) => {
    dialogRef.current = node
    node?.addEventListener('close', () => setOpen(false))
  }, [])

  if (!bridgeIp || !snapshot) return null

  const total = snapshot.running + snapshot.queued
  const busy = total >= BUSY_THRESHOLD

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) dialog.close()
  }

  return (
    <>
      <button
        type="button"
        className={`bridge-button queue-counter${busy ? ' busy' : ''}`}
        data-help-key="toolbar-queue"
        onClick={() => setOpen(true)}
      >
        {total} <span className="toolbar-badge-unit">queued</span>
      </button>

      <dialog ref={attachDialog} className="form-dialog bridge-overlay" onClick={handleBackdropClick}>
        <h3>Request queue</h3>
        <p className="field-hint">
          {snapshot.settings.maxConcurrent} at a time, at least {snapshot.settings.minTime}ms apart -- every
          request to this bridge, from any tab or background job, funnels through here so it's never hit
          harder than this.
        </p>
        {snapshot.entries.length === 0 ? (
          <p className="field-hint">Nothing queued right now.</p>
        ) : (
          <table className="queue-entry-table">
            <thead>
              <tr>
                <th>Request</th>
                <th>Priority</th>
                <th>Status</th>
                <th>Waited</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.entries.map((entry) => (
                <tr key={entry.id}>
                  <td>
                    {entry.method} {entry.resource || '(all)'}
                  </td>
                  <td>{entry.priority}</td>
                  <td className={entry.status === 'running' ? 'queue-entry-running' : undefined}>{entry.status}</td>
                  <td>{(entry.waitedMs / 1000).toFixed(1)}s</td>
                </tr>
              ))}
            </tbody>
          </table>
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
