import { useEffect, useRef } from 'react'

interface LightSensitivityNoticeOverlayProps {
  open: boolean
  onDismiss: () => void
}

export function LightSensitivityNoticeOverlay({ open, onDismiss }: LightSensitivityNoticeOverlayProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog ref={dialogRef} className="form-dialog light-sensitivity-notice">
      <h3>⚠️ Before you use HeyHue's light effects</h3>
      <p className="light-sensitivity-notice-lead">
        Several features -- Huephoria's audio-reactive racks and Strobe design especially, plus Entertainment streaming in
        general -- can change your lights' color and brightness <strong>very quickly</strong>, including genuine strobe
        speeds. That's deliberate: it's the whole point of some of these effects, the same way a real strobe light at a
        concert or club is deliberate.
      </p>
      <p>
        Rapid flashing light can trigger seizures in people with photosensitive epilepsy, and migraines, dizziness or
        discomfort in others -- including people with no history of either.
      </p>
      <ul>
        <li>If you or anyone who can see the lights has epilepsy or has ever had a seizure, talk to a doctor first.</li>
        <li>
          <strong>Stop the effect immediately</strong> if anyone feels dizzy, gets a headache, sees altered or blurred
          vision, has eye or muscle twitching, feels disoriented, or experiences any other discomfort.
        </li>
        <li>Don't run flashing effects where people who haven't seen this notice (guests, children) can see them.</li>
      </ul>
      <p className="field-hint">
        HeyHue gives you the controls, including the fast/strobe ones -- using them responsibly is on you, same as it
        would be with any other strobe light. See Help → About for the full notice any time.
      </p>
      <div className="dialog-actions">
        <button type="button" className="button-primary" onClick={onDismiss}>
          Got it
        </button>
      </div>
    </dialog>
  )
}
