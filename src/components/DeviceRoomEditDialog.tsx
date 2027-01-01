import { useEffect, useRef, useState, type MouseEvent } from 'react'
import {
  createBridgeBehaviorInstance,
  getBridgeBehaviorInstances,
  getBridgeGroups,
  getBridgeHomeId,
  getBridgeLights,
  getBridgeScenes,
  getDevices,
  getV2Resource,
  moveDeviceToRoom,
  renameDevice,
  setLightPowerup,
  setMotionSensitivity,
  type BridgeBehaviorInstance,
  type BridgeGroup,
  type BridgeLightRef,
  type BridgeScene,
  type BridgeSource,
  type Device,
} from '../lib/bridgeSource'
import { humanizeBridgeError } from '../lib/bridgeErrors'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'
import { getSettings } from '../api/hueSettings'
import { reconcileSceneFamilies, type SceneFamily } from '../api/hueSceneFamilies'
import { LightConfigFields } from './LightConfigFields'
import { MotionSensitivityDialog, sensitivityLabel } from './MotionSensitivityDialog'
import { MotionSlotEditDialog } from './MotionSlotEditDialog'
import type { SceneTarget } from './SwitchButtonDialogs'
import {
  buildMotionWhere,
  emptyMotionTargetState,
  findDuplicateMotionStartIndex,
  motionSlotEnd,
  motionSlotsToRaw,
  newMotionSlotForNow,
  rawToMotionSlots,
  seedDefaultMotionSlots,
  seedMotionTargetState,
  sortMotionSlots,
  type MotionTargetState,
  type MotionTimeSlotDraft,
  type MotionTimeslotsRaw,
} from '../lib/motionBehavior'
import { formatTime } from '../lib/switchTimeBased'

interface MotionBehaviorConfiguration {
  motion?: {
    motion_service?: { rid: string; rtype: string }
    where?: { group?: { rid: string; rtype: string } }[]
    when?: MotionTimeslotsRaw
  }
  light_level?: unknown
  source?: { rid: string; rtype: string }
  [key: string]: unknown
}

const PLUG_POWERUP_PRESETS = ['safety', 'powerfail'] as const

const PLUG_POWERUP_OVERRIDES = {
  safety: { label: 'Standard', hint: 'Always turns on' },
}

interface DeviceRoomEditDialogProps {
  open: boolean
  source: BridgeSource
  deviceId: string
  deviceName: string
  onSaved?: () => void
  onClose: () => void
}

export function DeviceRoomEditDialog({ open, source, deviceId, deviceName, onSaved, onClose }: DeviceRoomEditDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [devices, setDevices] = useState<Device[]>([])
  const [name, setName] = useState('')
  const [rooms, setRooms] = useState<BridgeGroup[]>([])
  const [initialRoomId, setInitialRoomId] = useState('')
  const [roomId, setRoomId] = useState('')
  const [lightServiceId, setLightServiceId] = useState<string | null>(null)
  const [isPlugDevice, setIsPlugDevice] = useState(false)
  const [powerupPreset, setPowerupPreset] = useState<string | undefined>(undefined)
  const [motionServiceId, setMotionServiceId] = useState<string | null>(null)
  const [sensitivity, setSensitivity] = useState(0)
  const [sensitivityMax, setSensitivityMax] = useState(0)
  const [sensitivityDialogOpen, setSensitivityDialogOpen] = useState(false)
  const [siblingMotionInstance, setSiblingMotionInstance] = useState<BridgeBehaviorInstance | null>(null)
  const [creatingMotionInstance, setCreatingMotionInstance] = useState(false)
  const [createMotionInstanceError, setCreateMotionInstanceError] = useState<string | null>(null)
  const [zones, setZones] = useState<BridgeGroup[]>([])
  const [scenes, setScenes] = useState<BridgeScene[]>([])
  const [lights, setLights] = useState<BridgeLightRef[]>([])
  const [sceneFamilies, setSceneFamilies] = useState<SceneFamily[]>([])
  const [bridgeHomeId, setBridgeHomeId] = useState<string | null>(null)
  const [timeFormat, setTimeFormat] = useState<'24h' | '12h'>('24h')
  const [motionInstanceId, setMotionInstanceId] = useState<string | null>(null)
  const [motionConfigOriginal, setMotionConfigOriginal] = useState<MotionBehaviorConfiguration | null>(null)
  const [motionInstanceScriptId, setMotionInstanceScriptId] = useState<string | null>(null)
  const [motionInstanceMetadata, setMotionInstanceMetadata] = useState<{ name?: string } | undefined>(undefined)
  const [motionTarget, setMotionTarget] = useState<MotionTargetState>(emptyMotionTargetState())
  const [motionTargetTouched, setMotionTargetTouched] = useState(false)
  const [motionSlots, setMotionSlots] = useState<MotionTimeSlotDraft[]>([])
  const [motionSlotsTouched, setMotionSlotsTouched] = useState(false)
  const [editingSlotIndex, setEditingSlotIndex] = useState<number | null>(null)
  const [motionAddOverwrite, setMotionAddOverwrite] = useState<MotionTimeSlotDraft | null>(null)
  const motionOverwriteDialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    // oxlint-disable-next-line react/set-state-in-effect -- fetching fresh rooms each time this opens is intentional here
    setLoading(true)
    setError(null)
    setSaveError(null)
    void (async () => {
      try {
        const [fetchedRooms, devices] = await Promise.all([getBridgeGroups(source, 'room'), getDevices(source)])
        if (cancelled) return
        setRooms(fetchedRooms)
        setDevices(devices)
        const ownRoom = fetchedRooms.find((room) => room.children?.some((c) => c.rtype === 'device' && c.rid === deviceId))
        setInitialRoomId(ownRoom?.id ?? '')
        setRoomId(ownRoom?.id ?? '')

        const ownDevice = devices.find((d) => d.id === deviceId)
        setName(ownDevice?.metadata?.name ?? deviceName)
        setIsPlugDevice(ownDevice?.metadata?.archetype === 'plug')
        const lightRid = ownDevice?.services?.find((s) => s.rtype === 'light')?.rid ?? null
        setLightServiceId(lightRid)
        if (lightRid) {
          const [light] = (await getV2Resource(source, `light/${lightRid}`)) as { powerup?: { preset?: string } }[]
          if (!cancelled) setPowerupPreset(light?.powerup?.preset)
        } else {
          setPowerupPreset(undefined)
        }

        const motionRid = ownDevice?.services?.find((s) => s.rtype === 'motion')?.rid ?? null
        setMotionServiceId(motionRid)
        if (motionRid) {
          const [[motion], fetchedZones, fetchedScenes, homeId, instances, settings, fetchedLights] = await Promise.all([
            getV2Resource(source, `motion/${motionRid}`) as Promise<
              { sensitivity?: { sensitivity?: number; sensitivity_max?: number } }[]
            >,
            getBridgeGroups(source, 'zone'),
            getBridgeScenes(source),
            getBridgeHomeId(source),
            getBridgeBehaviorInstances(source),
            getSettings(),
            getBridgeLights(source),
          ])
          if (cancelled) return
          setSensitivity(motion?.sensitivity?.sensitivity ?? 0)
          setSensitivityMax(motion?.sensitivity?.sensitivity_max ?? 0)
          setZones(fetchedZones)
          setScenes(fetchedScenes)
          setLights(fetchedLights)
          void reconcileSceneFamilies(fetchedScenes.map((s) => ({ id: s.id, name: s.metadata?.name ?? s.id }))).then(
            (families) => {
              if (!cancelled) setSceneFamilies(families)
            },
          )
          setBridgeHomeId(homeId)
          setTimeFormat(settings.timeFormat)

          const matching = instances.find((i) => (i.configuration as MotionBehaviorConfiguration | undefined)?.source?.rid === deviceId)
          setMotionInstanceId(matching?.id ?? null)
          setMotionInstanceScriptId(matching?.script_id ?? null)
          setMotionInstanceMetadata(matching?.metadata)
          const motionConfig = matching?.configuration as MotionBehaviorConfiguration | undefined
          setMotionConfigOriginal(motionConfig ?? null)
          setSiblingMotionInstance(
            matching
              ? null
              : (instances.find((i) => (i.configuration as MotionBehaviorConfiguration | undefined)?.motion !== undefined) ?? null)
          )

          const target = seedMotionTargetState(motionConfig?.motion?.where, homeId)
          setMotionTarget(target)
          const targetIds = target.allLamps ? (homeId ? [homeId] : []) : target.existingZoneId ? [target.existingZoneId] : target.roomIds
          setMotionSlots(rawToMotionSlots(motionConfig?.motion?.when, targetIds) ?? seedDefaultMotionSlots(targetIds))
          setMotionTargetTouched(false)
          setMotionSlotsTouched(false)
          setEditingSlotIndex(null)
        } else {
          setMotionInstanceId(null)
          setMotionInstanceScriptId(null)
          setMotionInstanceMetadata(undefined)
          setMotionConfigOriginal(null)
          setMotionTarget(emptyMotionTargetState())
          setMotionSlots([])
          setMotionTargetTouched(false)
          setMotionSlotsTouched(false)
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load rooms.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [open, source, deviceId, deviceName])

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
    const dialog = motionOverwriteDialogRef.current
    if (!dialog) return
    if (motionAddOverwrite && !dialog.open) dialog.showModal()
    if (!motionAddOverwrite && dialog.open) dialog.close()
  }, [motionAddOverwrite])

  useEffect(() => {
    const dialog = motionOverwriteDialogRef.current
    if (!dialog) return
    const onOverwriteDialogClose = () => setMotionAddOverwrite(null)
    dialog.addEventListener('close', onOverwriteDialogClose)
    return () => dialog.removeEventListener('close', onOverwriteDialogClose)
  }, [])

  const handleMotionOverwriteBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    const dialog = motionOverwriteDialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) dialog.close()
  }

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) dialog.close()
  }

  const motionTargets = (state: MotionTargetState): SceneTarget[] => {
    if (state.allLamps) return bridgeHomeId ? [{ id: bridgeHomeId, name: 'All lamps', rtype: 'bridge_home' }] : []
    if (state.existingZoneId) {
      const zone = zones.find((z) => z.id === state.existingZoneId)
      return [{ id: state.existingZoneId, name: zone?.metadata?.name ?? state.existingZoneId, rtype: 'zone' }]
    }
    return state.roomIds.map((rid) => ({
      id: rid,
      name: rooms.find((r) => r.id === rid)?.metadata?.name ?? rid,
      rtype: 'room',
    }))
  }
  const motionTargetIds = (state: MotionTargetState): string[] => motionTargets(state).map((t) => t.id)

  const retargetMotionSlots = (newTargetIds: string[]) => {
    setMotionSlotsTouched(true)
    setMotionSlots((prev) =>
      prev.map((s) => ({
        ...s,
        onMotionSceneByRoom: Object.fromEntries(newTargetIds.map((rid) => [rid, s.onMotionSceneByRoom[rid] ?? null])),
        noMotion: {
          ...s.noMotion,
          actionByRoom: Object.fromEntries(newTargetIds.map((rid) => [rid, s.noMotion.actionByRoom[rid] ?? 'all_off'])),
        },
      })),
    )
  }

  const toggleMotionAllLamps = (checked: boolean) => {
    setMotionTargetTouched(true)
    const next: MotionTargetState = { allLamps: checked, roomIds: [], existingZoneId: '' }
    setMotionTarget(next)
    retargetMotionSlots(motionTargetIds(next))
  }
  const toggleMotionRoom = (roomId: string, checked: boolean) => {
    setMotionTargetTouched(true)
    const next: MotionTargetState = {
      allLamps: false,
      existingZoneId: '',
      roomIds: checked ? [...motionTarget.roomIds, roomId] : motionTarget.roomIds.filter((r) => r !== roomId),
    }
    setMotionTarget(next)
    retargetMotionSlots(motionTargetIds(next))
  }
  const selectMotionZone = (zoneId: string) => {
    setMotionTargetTouched(true)
    const next: MotionTargetState = { allLamps: false, roomIds: [], existingZoneId: zoneId }
    setMotionTarget(next)
    retargetMotionSlots(motionTargetIds(next))
  }

  const addMotionSlot = () => {
    const candidate = newMotionSlotForNow(motionTargetIds(motionTarget))
    if (findDuplicateMotionStartIndex(motionSlots, candidate.hour, candidate.minute) !== -1) {
      setMotionAddOverwrite(candidate)
      return
    }
    setMotionSlotsTouched(true)
    setMotionSlots((prev) => sortMotionSlots([...prev, candidate]))
  }

  const confirmMotionAddOverwrite = () => {
    if (!motionAddOverwrite) return
    const duplicateIndex = findDuplicateMotionStartIndex(motionSlots, motionAddOverwrite.hour, motionAddOverwrite.minute)
    setMotionSlotsTouched(true)
    setMotionSlots((prev) => sortMotionSlots([...prev.filter((_, i) => i !== duplicateIndex), motionAddOverwrite]))
    setMotionAddOverwrite(null)
  }
  const removeMotionSlot = (index: number) => {
    if (motionSlots.length <= 2) return
    setMotionSlotsTouched(true)
    setMotionSlots((prev) => prev.filter((_, i) => i !== index))
  }
  const updateMotionSlot = (index: number, next: MotionTimeSlotDraft) => {
    setMotionSlotsTouched(true)
    setMotionSlots((prev) => {
      const current = prev[index]
      if (next.hour !== current.hour || next.minute !== current.minute) {
        const duplicateIndex = findDuplicateMotionStartIndex(prev, next.hour, next.minute, index)
        return sortMotionSlots([...prev.filter((_, i) => i !== index && i !== duplicateIndex), next])
      }
      return prev.map((s, i) => (i === index ? next : s))
    })
  }

  const performSave = async (roomChanged: boolean, motionChanged: boolean, nameChanged: boolean) => {
    setSaving(true)
    try {
      if (nameChanged) {
        await renameDevice(source, deviceId, name.trim())
      }
      if (roomChanged) {
        const toRoom = rooms.find((r) => r.id === roomId)
        const fromRoom = rooms.find((r) => r.id === initialRoomId)
        if (toRoom && fromRoom) {
          await moveDeviceToRoom(source, deviceId, fromRoom, toRoom)
        } else if (toRoom) {
          await getV2Resource(source, `room/${toRoom.id}`, {
            method: 'PUT',
            body: { children: [...(toRoom.children ?? []), { rid: deviceId, rtype: 'device' }] },
          })
        }
      }
      if (motionChanged && motionInstanceId && motionConfigOriginal && motionInstanceScriptId) {
        const targetIds = motionTargetIds(motionTarget)
        const updatedMotion = {
          ...motionConfigOriginal.motion,
          ...(motionTargetTouched ? { where: buildMotionWhere(motionTarget, bridgeHomeId) } : {}),
          ...(motionSlotsTouched ? { when: motionSlotsToRaw(motionSlots, targetIds) } : {}),
        }
        await getV2Resource(source, 'behavior_instance', {
          method: 'POST',
          body: {
            script_id: motionInstanceScriptId,
            enabled: true,
            metadata: motionInstanceMetadata,
            configuration: { ...motionConfigOriginal, motion: updatedMotion },
          },
        })
      }
      onSaved?.()
      dialogRef.current?.close()
    } catch (err) {
      setSaveError(err instanceof Error ? humanizeBridgeError(err.message) : 'Failed to save room.')
    } finally {
      setSaving(false)
    }
  }

  const handleCreateMotionInstance = async () => {
    if (!siblingMotionInstance || !motionServiceId) return

    const targetIds = motionTargetIds(motionTarget)
    if (targetIds.length === 0) {
      setCreateMotionInstanceError('Pick at least one room, zone, or "All lamps" under Lamps before saving.')
      return
    }
    const incompleteSlot = motionSlots.find((s) => targetIds.some((rid) => !s.onMotionSceneByRoom[rid]))
    if (incompleteSlot) {
      setCreateMotionInstanceError(
        `Every time range needs a scene chosen for every room before saving -- "${formatTime(incompleteSlot.hour, incompleteSlot.minute, timeFormat)}" is still missing one.`,
      )
      return
    }

    setCreatingMotionInstance(true)
    setCreateMotionInstanceError(null)
    try {
      const siblingConfig = siblingMotionInstance.configuration as MotionBehaviorConfiguration
      const newInstanceId = await createBridgeBehaviorInstance(source, {
        script_id: siblingMotionInstance.script_id,
        enabled: true,
        metadata: { name: `${(name || deviceName).trim()} behavior` },
        configuration: {
          ...siblingConfig,
          source: { rid: deviceId, rtype: 'device' },
          motion: {
            ...siblingConfig.motion,
            motion_service: { rid: motionServiceId, rtype: 'motion' },
            where: buildMotionWhere(motionTarget, bridgeHomeId),
            when: motionSlotsToRaw(motionSlots, targetIds),
          },
        },
      })
      const instances = await getBridgeBehaviorInstances(source)
      const created = instances.find((i) => i.id === newInstanceId) ?? null
      setMotionInstanceId(created?.id ?? newInstanceId)
      setMotionInstanceScriptId(created?.script_id ?? siblingMotionInstance.script_id)
      setMotionInstanceMetadata(created?.metadata)
      setMotionConfigOriginal((created?.configuration as MotionBehaviorConfiguration | undefined) ?? null)
      setMotionTargetTouched(false)
      setMotionSlotsTouched(false)
      onSaved?.()
    } catch (err) {
      setCreateMotionInstanceError(err instanceof Error ? humanizeBridgeError(err.message) : 'Failed to create the motion automation.')
    } finally {
      setCreatingMotionInstance(false)
    }
  }

  const handleSave = async () => {
    const device = devices.find((d) => d.id === deviceId)
    const trimmedName = name.trim()
    const nameChanged = trimmedName && trimmedName !== (device?.metadata?.name ?? deviceName)
    const roomChanged = roomId && roomId !== initialRoomId
    const motionChanged = motionInstanceId && motionConfigOriginal && (motionTargetTouched || motionSlotsTouched)
    if (!nameChanged && !roomChanged && !motionChanged) {
      dialogRef.current?.close()
      return
    }
    setSaveError(null)

    if (motionChanged) {
      const targetIds = motionTargetIds(motionTarget)
      if (targetIds.length === 0) {
        setSaveError('Pick at least one room, zone, or "All lamps" under Lamps before saving.')
        return
      }
      const incompleteSlot = motionSlotsTouched && motionSlots.find((s) => targetIds.some((rid) => !s.onMotionSceneByRoom[rid]))
      if (incompleteSlot) {
        setSaveError(
          `Every time range needs a scene chosen for every room before saving -- "${formatTime(incompleteSlot.hour, incompleteSlot.minute, timeFormat)}" is still missing one.`,
        )
        return
      }
    }

    await performSave(Boolean(roomChanged), Boolean(motionChanged), Boolean(nameChanged))
  }

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <h3>{deviceName}</h3>

      {loading && <p role="status">Loading…</p>}
      {error && (
        <p role="alert" className="field">
          {error}
        </p>
      )}

      {!loading && !error && (
        <label className="field">
          <span>Name</span>
          <input type="text" name="device-room-edit-name" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
      )}

      {!loading && !error && (
        <label className="field">
          <span>Room</span>
          <select name="device-room-edit-room" value={roomId} onChange={(e) => setRoomId(e.target.value)}>
            <option value="">No room</option>
            {rooms.map((room) => (
              <option key={room.id} value={room.id}>
                {room.metadata?.name ?? room.id}
              </option>
            ))}
          </select>
        </label>
      )}

      {!loading && !error && lightServiceId && isPlugDevice && (
        <LightConfigFields
          showFunction={false}
          presetValues={PLUG_POWERUP_PRESETS}
          presetOverrides={PLUG_POWERUP_OVERRIDES}
          powerOnHint="What should this plug do when switched on at the wall, or after a power cut?"
          initialPowerupPreset={powerupPreset}
          onPickPowerup={async (powerup) => {
            await setLightPowerup(source, lightServiceId, powerup)
            onSaved?.()
          }}
        />
      )}

      {!loading && !error && motionServiceId && !motionInstanceId && !siblingMotionInstance && (
        <p className="field-hint">
          No existing motion automation found for this sensor, and no other motion sensor on this bridge
          has one yet either to copy its setup from -- configure at least one motion sensor's Lamps/Time
          ranges via the Hue app first, then this dialog can clone that setup for every other sensor from
          here.
        </p>
      )}

      {!loading && !error && motionServiceId && !motionInstanceId && siblingMotionInstance && (
        <p className="field-hint">
          This sensor has no motion automation (Lamps target + Time ranges) yet -- never configured via
          the Hue app or here. Fill in the Lamps target and at least one time range below, then click
          "Create motion automation" to set it up.
        </p>
      )}

      {!loading && !error && motionServiceId && (motionInstanceId || siblingMotionInstance) && (
        <fieldset className="field">
          <legend>Lamps</legend>
          <label className="checkbox-row">
            <input type="checkbox" checked={motionTarget.allLamps} onChange={(e) => toggleMotionAllLamps(e.target.checked)} />
            All lamps
          </label>
          {rooms.map((room) => (
            <label key={room.id} className="checkbox-row">
              <input
                type="checkbox"
                checked={motionTarget.roomIds.includes(room.id)}
                disabled={motionTarget.allLamps || !!motionTarget.existingZoneId}
                onChange={(e) => toggleMotionRoom(room.id, e.target.checked)}
              />
              {room.metadata?.name ?? room.id}
            </label>
          ))}
          {zones.length > 0 && <p className="switch-target-section-label">Zones</p>}
          {zones.map((zone) => (
            <label key={zone.id} className="checkbox-row">
              <input
                type="checkbox"
                checked={motionTarget.existingZoneId === zone.id}
                disabled={motionTarget.allLamps}
                onChange={(e) => selectMotionZone(e.target.checked ? zone.id : '')}
              />
              {zone.metadata?.name ?? zone.id}
            </label>
          ))}
        </fieldset>
      )}

      {!loading && !error && motionServiceId && (motionInstanceId || siblingMotionInstance) && (
        <fieldset className="field fieldset-with-action">
          <legend>Automation</legend>
          <button type="button" className="icon-button fieldset-action-button" aria-label="Add time range" onClick={addMotionSlot}>
            +
          </button>
          <div className="entry-list">
            {motionSlots.map((slot, index) => {
              const end = motionSlotEnd(motionSlots, index)
              const targets = motionTargets(motionTarget)
              const summary = targets
                .map((t) => {
                  const sceneId = slot.onMotionSceneByRoom[t.id]
                  const sceneName = sceneId ? (scenes.find((s) => s.id === sceneId)?.metadata?.name ?? sceneId) : 'none'
                  return targets.length > 1 ? `${t.name}: ${sceneName}` : sceneName
                })
                .join(', ')
              return (
                <button
                  key={`${slot.hour}:${slot.minute}`}
                  type="button"
                  className="sensor-settings-row"
                  onClick={() => setEditingSlotIndex(index)}
                >
                  <strong>
                    {formatTime(slot.hour, slot.minute, timeFormat)} - {formatTime(end.hour, end.minute, timeFormat)}
                  </strong>
                  <span className="field-hint">{summary}</span>
                </button>
              )
            })}
          </div>
        </fieldset>
      )}

      {!loading && !error && motionServiceId && !motionInstanceId && siblingMotionInstance && (
        <div className="field">
          <button type="button" onClick={() => void handleCreateMotionInstance()} disabled={creatingMotionInstance}>
            {creatingMotionInstance ? 'Creating…' : 'Create motion automation'}
          </button>
          {createMotionInstanceError && (
            <p role="alert" className="field">
              {createMotionInstanceError}
            </p>
          )}
        </div>
      )}

      {motionServiceId && (motionInstanceId || siblingMotionInstance) && (
        <MotionSlotEditDialog
          open={editingSlotIndex !== null}
          slot={editingSlotIndex !== null ? motionSlots[editingSlotIndex] : null}
          endTime={editingSlotIndex !== null ? motionSlotEnd(motionSlots, editingSlotIndex) : null}
          allSlots={motionSlots}
          slotIndex={editingSlotIndex}
          targets={motionTargets(motionTarget)}
          scenes={scenes}
          scenePicker={{
            source,
            families: sceneFamilies,
            rooms,
            zones,
            devices,
            lights,
            onFamiliesChange: setSceneFamilies,
          }}
          timeFormat={timeFormat}
          onDelete={
            motionSlots.length > 2 && editingSlotIndex !== null
              ? () => {
                  removeMotionSlot(editingSlotIndex)
                  setEditingSlotIndex(null)
                }
              : null
          }
          onChange={(next) => {
            if (editingSlotIndex !== null) updateMotionSlot(editingSlotIndex, next)
          }}
          onClose={() => setEditingSlotIndex(null)}
        />
      )}

      <dialog ref={motionOverwriteDialogRef} className="form-dialog" onClick={handleMotionOverwriteBackdropClick}>
        <h3>Overwrite this time range?</h3>
        <p className="field-hint">
          {motionAddOverwrite &&
            `A time range already starts at ${formatTime(motionAddOverwrite.hour, motionAddOverwrite.minute, timeFormat)} -- overwrite it?`}
        </p>
        <div className="dialog-actions">
          <button type="button" onClick={() => setMotionAddOverwrite(null)}>
            Cancel
          </button>
          <button type="button" onClick={confirmMotionAddOverwrite}>
            Overwrite
          </button>
        </div>
      </dialog>

      {!loading && !error && motionServiceId && (
        <fieldset className="field">
          <legend>Performance</legend>
          <button type="button" className="sensor-settings-row" onClick={() => setSensitivityDialogOpen(true)}>
            <strong>Motion sensitivity</strong>
            <span className="field-hint">{sensitivityLabel(sensitivity, sensitivityMax)}</span>
          </button>
        </fieldset>
      )}

      {motionServiceId && (
        <MotionSensitivityDialog
          open={sensitivityDialogOpen}
          initialValue={sensitivity}
          max={sensitivityMax}
          onConfirm={async (value) => {
            await setMotionSensitivity(source, motionServiceId, value)
            setSensitivity(value)
            onSaved?.()
          }}
          onClose={() => setSensitivityDialogOpen(false)}
        />
      )}

      {saveError && (
        <p role="alert" className="field">
          {saveError}
        </p>
      )}

      <div className="dialog-actions">
        <button type="button" onClick={() => dialogRef.current?.close()} disabled={saving}>
          Cancel
        </button>
        <button type="button" onClick={() => void handleSave()} disabled={saving || loading}>
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </dialog>
  )
}
