import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import type { BridgeGroup, Device } from '../lib/bridgeSource'
import { categorize } from '../lib/deviceCategory'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'
import type { MemberOption } from '../lib/entertainmentPlacement'

interface AreaLightsSelection {
  allLamps: boolean
  roomIds: string[]
  lightIdsByRoom: Record<string, string[]>
}

const EMPTY_SELECTION: AreaLightsSelection = { allLamps: false, roomIds: [], lightIdsByRoom: {} }

interface RoomLightOption extends MemberOption {
  capable: boolean
}

function buildLightsByRoom(rooms: BridgeGroup[], devices: Device[], capableLightIds: Set<string>): Record<string, RoomLightOption[]> {
  const map: Record<string, RoomLightOption[]> = {}
  for (const room of rooms) {
    const list: RoomLightOption[] = []
    for (const child of room.children ?? []) {
      if (child.rtype !== 'device') continue
      const device = devices.find((d) => d.id === child.rid)
      if (!device || categorize(device) !== 'lights') continue
      const lightId = device.services?.find((s) => s.rtype === 'light')?.rid
      if (lightId) list.push({ id: lightId, name: device.metadata?.name ?? lightId, capable: capableLightIds.has(lightId) })
    }
    map[room.id] = list
  }
  return map
}

function resolveSelectedLightIds(
  selection: AreaLightsSelection,
  lightsByRoom: Record<string, RoomLightOption[]>,
  allLights: MemberOption[],
): string[] {
  if (selection.allLamps) return allLights.map((l) => l.id)
  const ids = new Set<string>()
  for (const roomId of selection.roomIds) {
    for (const light of lightsByRoom[roomId] ?? []) {
      if (light.capable) ids.add(light.id)
    }
  }
  for (const roomIds of Object.values(selection.lightIdsByRoom)) {
    for (const id of roomIds) ids.add(id)
  }
  return [...ids]
}

export function ChooseMusicAreaDialog({
  open,
  rooms,
  devices,
  lights,
  onCreate,
  onGoToEntertainment,
  onClose,
}: {
  open: boolean
  rooms: BridgeGroup[]
  devices: Device[]
  lights: MemberOption[]
  onCreate: (lightIds: string[]) => Promise<void>
  onGoToEntertainment: () => void
  onClose: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [selection, setSelection] = useState<AreaLightsSelection>(EMPTY_SELECTION)
  const [expandedRoomIds, setExpandedRoomIds] = useState<Set<string>>(new Set())
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const capableLightIds = useMemo(() => new Set(lights.map((l) => l.id)), [lights])
  const lightsByRoom = useMemo(() => buildLightsByRoom(rooms, devices, capableLightIds), [rooms, devices, capableLightIds])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  useEffect(() => {
    if (open) {
      // oxlint-disable-next-line react/set-state-in-effect -- resetting for a fresh prompt each time this opens
      setSelection(EMPTY_SELECTION)
      setSubmitting(false)
      setError(null)
    }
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

  const toggleAllLamps = (checked: boolean) => {
    setSelection(checked ? { allLamps: true, roomIds: [], lightIdsByRoom: {} } : { ...selection, allLamps: false })
  }

  const toggleRoom = (roomId: string, checked: boolean) => {
    setSelection((prev) => {
      const roomIds = checked ? [...prev.roomIds, roomId] : prev.roomIds.filter((id) => id !== roomId)
      const lightIdsByRoom = { ...prev.lightIdsByRoom }
      delete lightIdsByRoom[roomId]
      return { allLamps: false, roomIds, lightIdsByRoom }
    })
  }

  const toggleLight = (roomId: string, lightId: string, checked: boolean) => {
    setSelection((prev) => {
      const roomCapableLightIds = (lightsByRoom[roomId] ?? []).filter((l) => l.capable).map((l) => l.id)
      const current = prev.roomIds.includes(roomId) ? roomCapableLightIds : (prev.lightIdsByRoom[roomId] ?? [])
      const nextLights = checked ? [...current, lightId] : current.filter((id) => id !== lightId)
      const roomIds = prev.roomIds.filter((id) => id !== roomId)
      const lightIdsByRoom = { ...prev.lightIdsByRoom }
      if (roomCapableLightIds.length > 0 && nextLights.length === roomCapableLightIds.length) {
        delete lightIdsByRoom[roomId]
        roomIds.push(roomId)
      } else {
        lightIdsByRoom[roomId] = nextLights
      }
      return { allLamps: false, roomIds, lightIdsByRoom }
    })
  }

  const toggleRoomExpanded = (roomId: string) => {
    setExpandedRoomIds((prev) => {
      const next = new Set(prev)
      if (next.has(roomId)) next.delete(roomId)
      else next.add(roomId)
      return next
    })
  }

  const selectedLightIds = resolveSelectedLightIds(selection, lightsByRoom, lights)

  const handleCreate = async () => {
    setSubmitting(true)
    setError(null)
    try {
      await onCreate(selectedLightIds)
      dialogRef.current?.close()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create the entertainment area.')
      setSubmitting(false)
    }
  }

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <h3>Which lights?</h3>
      <p className="field-hint">
        An entertainment area will get created for this as required. Choose which lights, or create
        one of type "
        <button type="button" className="link-button" onClick={() => onGoToEntertainment()}>
          Music
        </button>
        " yourself.
      </p>

      <div className="field">
        <label className="checkbox-row">
          <input type="checkbox" checked={selection.allLamps} onChange={(e) => toggleAllLamps(e.target.checked)} />
          All lamps
        </label>

        {rooms.map((room) => {
          const expanded = expandedRoomIds.has(room.id)
          const roomLights = lightsByRoom[room.id] ?? []
          const roomCapableLights = roomLights.filter((l) => l.capable)
          const individuallySelected = selection.lightIdsByRoom[room.id] ?? []
          const allCapableLightsIndividuallyChecked =
            roomCapableLights.length > 0 && individuallySelected.length === roomCapableLights.length
          const roomChecked = selection.roomIds.includes(room.id) || allCapableLightsIndividuallyChecked
          const roomPartiallyPicked = !roomChecked && individuallySelected.length > 0
          return (
            <div key={room.id} className="switch-target-room">
              <div className="switch-target-room-header">
                <button
                  type="button"
                  className="switch-target-room-chevron"
                  aria-expanded={expanded}
                  aria-label={expanded ? `Collapse ${room.metadata?.name ?? room.id}` : `Expand ${room.metadata?.name ?? room.id}`}
                  onClick={() => toggleRoomExpanded(room.id)}
                  disabled={roomLights.length === 0}
                >
                  {expanded ? '▾' : '▸'}
                </button>
                <label
                  className="checkbox-row"
                  title={
                    roomLights.length === 0
                      ? 'Has no lights'
                      : roomCapableLights.length === 0
                        ? 'None of this room\'s lights are entertainment-capable'
                        : undefined
                  }
                >
                  <input
                    type="checkbox"
                    checked={roomChecked}
                    disabled={roomCapableLights.length === 0}
                    ref={(el) => {
                      if (el) el.indeterminate = roomPartiallyPicked
                    }}
                    onChange={(e) => toggleRoom(room.id, e.target.checked)}
                  />
                  {room.metadata?.name ?? room.id}
                </label>
              </div>
              {expanded && (
                <div className="switch-target-room-lights">
                  {roomLights.map((light) => (
                    <label
                      key={light.id}
                      className="checkbox-row"
                      title={light.capable ? undefined : 'Not entertainment-capable'}
                    >
                      <input
                        type="checkbox"
                        checked={light.capable && (roomChecked || individuallySelected.includes(light.id))}
                        disabled={!light.capable}
                        onChange={(e) => toggleLight(room.id, light.id, e.target.checked)}
                      />
                      {light.name}
                    </label>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {error && (
        <p role="alert" className="field">
          {error}
        </p>
      )}

      <div className="dialog-actions">
        <button type="button" onClick={() => dialogRef.current?.close()} disabled={submitting}>
          Cancel
        </button>
        <button type="button" onClick={() => void handleCreate()} disabled={submitting || selectedLightIds.length === 0}>
          {submitting ? 'Creating…' : 'Create'}
        </button>
      </div>
    </dialog>
  )
}
