import { useEffect, useRef, useState, type MouseEvent } from 'react'
import type { BridgeScene } from '../lib/bridgeSource'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'
import { formatTime } from '../lib/switchTimeBased'
import {
  findDuplicateMotionStartIndex,
  NO_MOTION_ACTION_LABELS,
  type MotionTimeSlotDraft,
  type NoMotionAction,
} from '../lib/motionBehavior'
import { ScenePicker } from './ScenePicker'
import { TimeSlotPicker } from './TimeSlotPicker'
import type { ScenePickerContext, SceneTarget } from './SwitchButtonDialogs'

interface MotionSlotEditDialogProps {
  open: boolean
  slot: MotionTimeSlotDraft | null
  endTime: { hour: number; minute: number } | null
  allSlots: MotionTimeSlotDraft[]
  slotIndex: number | null
  targets: SceneTarget[]
  scenes: BridgeScene[]
  scenePicker: ScenePickerContext
  timeFormat: '24h' | '12h'
  onDelete: (() => void) | null
  onChange: (slot: MotionTimeSlotDraft) => void
  onClose: () => void
}

export function MotionSlotEditDialog({
  open,
  slot,
  endTime,
  allSlots,
  slotIndex,
  targets,
  scenes,
  scenePicker,
  timeFormat,
  onDelete,
  onChange,
  onClose,
}: MotionSlotEditDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const overwriteDialogRef = useRef<HTMLDialogElement>(null)
  const [pickingTime, setPickingTime] = useState(false)
  const [pendingOverwrite, setPendingOverwrite] = useState<{ hour: number; minute: number } | null>(null)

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
    const dialog = overwriteDialogRef.current
    if (!dialog) return
    if (pendingOverwrite && !dialog.open) dialog.showModal()
    if (!pendingOverwrite && dialog.open) dialog.close()
  }, [pendingOverwrite])

  useEffect(() => {
    const dialog = overwriteDialogRef.current
    if (!dialog) return
    const onOverwriteDialogClose = () => setPendingOverwrite(null)
    dialog.addEventListener('close', onOverwriteDialogClose)
    return () => dialog.removeEventListener('close', onOverwriteDialogClose)
  }, [])

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) dialog.close()
  }

  const handleOverwriteBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    const dialog = overwriteDialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) dialog.close()
  }

  const handleTimeConfirmed = (hour: number, minute: number) => {
    if (!slot) return
    if (findDuplicateMotionStartIndex(allSlots, hour, minute, slotIndex ?? undefined) !== -1) {
      setPendingOverwrite({ hour, minute })
      return
    }
    onChange({ ...slot, hour, minute })
  }

  if (!slot) return <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick} />

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <h3>Edit time range</h3>
      {endTime && (
        <p className="field-hint">
          Choose what happens when motion is detected between {formatTime(slot.hour, slot.minute, timeFormat)} -{' '}
          {formatTime(endTime.hour, endTime.minute, timeFormat)}.
        </p>
      )}

      <label className="field">
        <span>This time range starts at</span>
        <button type="button" className="link-button" onClick={() => setPickingTime(true)}>
          {formatTime(slot.hour, slot.minute, timeFormat)}
        </button>
      </label>

      <p className="switch-target-section-label">On motion</p>
      {targets.map((target) => (
        <label key={target.id} className="field">
          <span>{target.name}</span>
          <ScenePicker
            name={`motion-slot-scene-${target.id}`}
            source={scenePicker.source}
            families={scenePicker.families}
            scenes={scenes}
            target={target}
            rooms={scenePicker.rooms}
            zones={scenePicker.zones}
            devices={scenePicker.devices}
            lights={scenePicker.lights}
            value={slot.onMotionSceneByRoom[target.id] ?? null}
            onFamiliesChange={scenePicker.onFamiliesChange}
            onChange={(sceneId) =>
              onChange({ ...slot, onMotionSceneByRoom: { ...slot.onMotionSceneByRoom, [target.id]: sceneId } })
            }
          />
        </label>
      ))}

      <p className="switch-target-section-label">After</p>
      <label className="checkbox-row">
        <input
          type="checkbox"
          checked={slot.noMotion.enabled}
          onChange={(e) => onChange({ ...slot, noMotion: { ...slot.noMotion, enabled: e.target.checked } })}
        />
        Turn off after no motion
      </label>
      {slot.noMotion.enabled && (
        <>
          <label className="field">
            <span>Minutes</span>
            <input
              type="number"
              name="motion-slot-no-motion-minutes"
              className="no-spinner-number"
              min={1}
              value={slot.noMotion.minutes}
              onFocus={(e) => e.target.select()}
              onChange={(e) => onChange({ ...slot, noMotion: { ...slot.noMotion, minutes: Number(e.target.value) } })}
            />
          </label>
          {targets.map((target) => (
            <label key={target.id} className="field">
              <span>{target.name}</span>
              <select
                name={`motion-slot-no-motion-action-${target.id}`}
                value={slot.noMotion.actionByRoom[target.id] ?? 'all_off'}
                onChange={(e) =>
                  onChange({
                    ...slot,
                    noMotion: {
                      ...slot.noMotion,
                      actionByRoom: { ...slot.noMotion.actionByRoom, [target.id]: e.target.value as NoMotionAction },
                    },
                  })
                }
              >
                {Object.entries(NO_MOTION_ACTION_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </>
      )}

      <p className="switch-target-section-label">During</p>
      <label className="checkbox-row">
        <input
          type="checkbox"
          checked={slot.doNotDisturb}
          onChange={(e) => onChange({ ...slot, doNotDisturb: e.target.checked })}
        />
        Do not disturb
      </label>
      <p className="field-hint">Avoid unwanted lighting changes during this time range.</p>

      <div className="dialog-actions">
        {onDelete && (
          <button type="button" className="button-danger" onClick={onDelete}>
            Delete time range
          </button>
        )}
        <button type="button" onClick={() => dialogRef.current?.close()}>
          Done
        </button>
      </div>

      <TimeSlotPicker
        open={pickingTime}
        initialHour={slot.hour}
        initialMinute={slot.minute}
        timeFormat={timeFormat}
        onConfirm={handleTimeConfirmed}
        onClose={() => setPickingTime(false)}
      />

      <dialog ref={overwriteDialogRef} className="form-dialog" onClick={handleOverwriteBackdropClick}>
        <h3>Overwrite this time range?</h3>
        <p className="field-hint">
          {pendingOverwrite && `A time range already starts at ${formatTime(pendingOverwrite.hour, pendingOverwrite.minute, timeFormat)} -- overwrite it?`}
        </p>
        <div className="dialog-actions">
          <button type="button" onClick={() => setPendingOverwrite(null)}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              if (pendingOverwrite) onChange({ ...slot, hour: pendingOverwrite.hour, minute: pendingOverwrite.minute })
              setPendingOverwrite(null)
            }}
          >
            Overwrite
          </button>
        </div>
      </dialog>
    </dialog>
  )
}
