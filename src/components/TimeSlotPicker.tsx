import { useEffect, useRef, useState } from 'react'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'
import { formatTime } from '../lib/switchTimeBased'
import type { MouseEvent } from 'react'

interface TimeSlotPickerProps {
  open: boolean
  initialHour: number
  initialMinute: number
  timeFormat: '24h' | '12h'
  onConfirm: (hour: number, minute: number) => void
  onClose: () => void
}

export function TimeSlotPicker({ open, initialHour, initialMinute, timeFormat, onConfirm, onClose }: TimeSlotPickerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [hour, setHour] = useState(initialHour)
  const [minute, setMinute] = useState(initialMinute)
  const hourListRef = useRef<HTMLUListElement>(null)
  const minuteListRef = useRef<HTMLUListElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      setHour(initialHour)
      setMinute(initialMinute)
      dialog.showModal()
    }
    if (!open && dialog.open) dialog.close()
  }, [open, initialHour, initialMinute])

  useEffect(() => {
    if (!open) return
    hourListRef.current?.querySelector('[data-selected="true"]')?.scrollIntoView({ block: 'center' })
    minuteListRef.current?.querySelector('[data-selected="true"]')?.scrollIntoView({ block: 'center' })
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
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <h3>Start time</h3>
      <p className="field-hint">{formatTime(hour, minute, timeFormat)}</p>
      <div className="time-slot-picker-columns">
        <ul className="time-slot-picker-column" ref={hourListRef}>
          {Array.from({ length: 24 }, (_, h) => (
            <li key={h}>
              <button
                type="button"
                className={h === hour ? 'selected' : undefined}
                data-selected={h === hour}
                onClick={() => setHour(h)}
              >
                {String(h).padStart(2, '0')}
              </button>
            </li>
          ))}
        </ul>
        <ul className="time-slot-picker-column" ref={minuteListRef}>
          {Array.from({ length: 60 }, (_, m) => (
            <li key={m}>
              <button
                type="button"
                className={m === minute ? 'selected' : undefined}
                data-selected={m === minute}
                onClick={() => setMinute(m)}
              >
                {String(m).padStart(2, '0')}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="dialog-actions">
        <button type="button" onClick={() => dialogRef.current?.close()}>
          Cancel
        </button>
        <button
          type="button"
          onClick={() => {
            onConfirm(hour, minute)
            dialogRef.current?.close()
          }}
        >
          Set
        </button>
      </div>
    </dialog>
  )
}
