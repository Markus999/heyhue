import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'
import { createGroup, getV2Resource, type BridgeSource } from '../lib/bridgeSource'
import { ROOM_CLASSES } from '../lib/groupTypes'
import type { UnitSystem } from '../lib/storage'
import { inputValueToMetersString, lengthUnitLabel, metersStringToInputValue } from '../lib/units'

export interface AvailableRoom {
  id: string
  name: string
}

type Mode = 'existing' | 'new'

interface AddRoomDialogProps {
  open: boolean
  onClose: () => void
  source: BridgeSource
  unitSystem: UnitSystem
  availableRooms: AvailableRoom[]
  onAdd: (input: {
    bridgeRoomId: string | null
    name: string
    lengthM: number
    widthM: number
    heightM: number | null
  }) => Promise<void>
}

interface V2RoomLike {
  id: string
  id_v1?: string
  metadata?: { name?: string }
}

export function AddRoomDialog({ open, onClose, source, unitSystem, availableRooms, onAdd }: AddRoomDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [mode, setMode] = useState<Mode>('existing')
  const [bridgeRoomId, setBridgeRoomId] = useState('')
  const [newName, setNewName] = useState('')
  const [createOnHue, setCreateOnHue] = useState(true)
  const [roomClass, setRoomClass] = useState<string>(ROOM_CLASSES[0])
  const [lengthM, setLengthM] = useState('4')
  const [widthM, setWidthM] = useState('3')
  const [heightM, setHeightM] = useState('')
  const [submitting, setSubmitting] = useState(false)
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
    if (open) {
      // oxlint-disable-next-line react/set-state-in-effect -- resetting the form each time the dialog opens is intentional here
      setMode(availableRooms.length > 0 ? 'existing' : 'new')
      setBridgeRoomId(availableRooms[0]?.id ?? '')
      setNewName('')
      setCreateOnHue(true)
      setRoomClass(ROOM_CLASSES[0])
      setLengthM('4')
      setWidthM('3')
      setHeightM('')
      setError(null)
      setSubmitting(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only reacting to `open`, not re-picking defaults every time `availableRooms` changes (e.g. right after adding one)
  }, [open])

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) dialog.close()
  }

  const lengthValue = Number(lengthM)
  const widthValue = Number(widthM)
  const heightValue = heightM.trim() === '' ? null : Number(heightM)
  const dimensionsValid = lengthValue > 0 && widthValue > 0 && (heightValue === null || heightValue > 0)
  const existingRoomsAvailable = availableRooms.length > 0
  const valid =
    dimensionsValid &&
    (mode === 'existing' ? existingRoomsAvailable && bridgeRoomId !== '' : newName.trim().length > 0)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!valid) return

    setSubmitting(true)
    setError(null)
    try {
      if (mode === 'existing') {
        const room = availableRooms.find((r) => r.id === bridgeRoomId)
        if (!room) return
        await onAdd({ bridgeRoomId: room.id, name: room.name, lengthM: lengthValue, widthM: widthValue, heightM: heightValue })
      } else {
        const trimmedName = newName.trim()
        let newBridgeRoomId: string | null = null
        if (createOnHue) {
          const groupId = await createGroup(source, {
            name: trimmedName,
            lights: [],
            type: 'Room',
            class: roomClass,
          })
          const freshRooms = (await getV2Resource(source, 'room')) as V2RoomLike[]
          const created = freshRooms.find((r) => r.id_v1 === `/groups/${groupId}`)
          if (!created) {
            throw new Error('Room was created on the bridge, but could not be found there afterwards.')
          }
          newBridgeRoomId = created.id
        }
        await onAdd({
          bridgeRoomId: newBridgeRoomId,
          name: trimmedName,
          lengthM: lengthValue,
          widthM: widthValue,
          heightM: heightValue,
        })
      }
      setSubmitting(false)
      dialogRef.current?.close()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add room')
      setSubmitting(false)
    }
  }

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <form onSubmit={handleSubmit}>
        <h3>Add room</h3>

        <div className="mode-tabs">
          <button type="button" className={mode === 'existing' ? 'active' : undefined} onClick={() => setMode('existing')}>
            Existing room
          </button>
          <button type="button" className={mode === 'new' ? 'active' : undefined} onClick={() => setMode('new')}>
            New room
          </button>
        </div>

        {!existingRoomsAvailable && (
          <p className="field-hint">
            Every room configured on the bridge has already been added to the canvas.
          </p>
        )}

        {mode === 'existing' ? (
          existingRoomsAvailable && (
            <label className="field">
              <span>Room</span>
              <select name="add-room-existing-room" value={bridgeRoomId} onChange={(e) => setBridgeRoomId(e.target.value)} autoFocus>
                {availableRooms.map((room) => (
                  <option key={room.id} value={room.id}>
                    {room.name}
                  </option>
                ))}
              </select>
            </label>
          )
        ) : (
          <>
            <label className="field">
              <span>Name</span>
              <input
                type="text"
                name="add-room-name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Living room"
                required
                autoFocus
              />
            </label>

            <label className="checkbox-row field">
              <input
                type="checkbox"
                name="add-room-create-on-hue"
                checked={createOnHue}
                onChange={(e) => setCreateOnHue(e.target.checked)}
              />
              Also create this room on Hue
            </label>
            <p className="field-hint">
              When on, this creates a real room on the bridge (visible in the Hue app too) --
              devices can then be dragged onto it here to actually move them into it.
            </p>

            {createOnHue && (
              <label className="field">
                <span>Room class</span>
                <select name="add-room-class" value={roomClass} onChange={(e) => setRoomClass(e.target.value)}>
                  {ROOM_CLASSES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}

        {(mode === 'new' || existingRoomsAvailable) && (
          <>
            <label className="field">
              <span>Dimensions ({lengthUnitLabel(unitSystem)})</span>
              <div className="dimensions-row">
                <input
                  type="number"
                  name="add-room-length"
                  min="0.1"
                  step="0.1"
                  placeholder="l"
                  aria-label={`Length (${lengthUnitLabel(unitSystem)})`}
                  value={metersStringToInputValue(lengthM, unitSystem)}
                  onChange={(e) => setLengthM(inputValueToMetersString(e.target.value, unitSystem))}
                  onFocus={(e) => e.target.select()}
                  required
                />
                <input
                  type="number"
                  name="add-room-width"
                  min="0.1"
                  step="0.1"
                  placeholder="w"
                  aria-label={`Width (${lengthUnitLabel(unitSystem)})`}
                  value={metersStringToInputValue(widthM, unitSystem)}
                  onChange={(e) => setWidthM(inputValueToMetersString(e.target.value, unitSystem))}
                  onFocus={(e) => e.target.select()}
                  required
                />
                <input
                  type="number"
                  name="add-room-height"
                  min="0.1"
                  step="0.1"
                  placeholder="h"
                  aria-label={`Height (${lengthUnitLabel(unitSystem)}, optional)`}
                  value={metersStringToInputValue(heightM, unitSystem)}
                  onChange={(e) => setHeightM(inputValueToMetersString(e.target.value, unitSystem))}
                  onFocus={(e) => e.target.select()}
                />
              </div>
            </label>
          </>
        )}

        {error && (
          <p role="alert" className="field">
            {error}
          </p>
        )}

        <div className="dialog-actions">
          <button type="button" onClick={onClose} disabled={submitting}>
            Cancel
          </button>
          <button type="submit" disabled={submitting || !valid}>
            {submitting ? 'Adding…' : 'Add'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
