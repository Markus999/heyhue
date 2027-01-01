import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import { useBridgeResource } from '../hooks/useBridgeResource'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { getAllActiveHeyHueScenes, listHeyHueScenes } from '../api/hueHeyHueScenes'
import { deleteRoom, listRooms, type Room } from '../api/hueRooms'
import {
  createBridgeGroup,
  deleteBridgeGroup,
  getBridgeGroupedLights,
  getBridgeGroups,
  getBridgeLights,
  getBridgeScenes,
  getCurrentBridgeId,
  getDevices,
  resolveGroupLightIds,
  setGroupedLightPower,
  updateBridgeGroup,
  type BridgeGroup,
  type BridgeGroupKind,
  type BridgeSource,
  type Device,
} from '../lib/bridgeSource'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'
import { releaseLightsForChange } from '../lib/releaseLights'
import { ROOM_ARCHETYPES, ROOM_ARCHETYPE_LABELS, type RoomArchetype } from '../lib/roomArchetypes'
import { loadGroupsTab, saveGroupsTab } from '../lib/storage'
import { PowerSwitch } from './PowerSwitch'
import { RemoveRoomDialog } from './RemoveRoomDialog'
import { ResourceIdButton } from './ResourceIdButton'

interface GroupsViewProps {
  source: BridgeSource
  onRequestApiSandbox: (input: { resource: string; id?: string }) => void
}

interface MemberOption {
  id: string
  name: string
}

interface GroupsData {
  rooms: BridgeGroup[]
  zones: BridgeGroup[]
  heyHueRooms: Room[]
  devices: Device[]
  lights: MemberOption[]
  groupedLightOnById: Map<string, boolean>
  activeSceneNameByGroupId: Map<string, string>
}

const KIND_LABELS: Record<BridgeGroupKind, string> = { room: 'Room', zone: 'Zone' }

async function fetchGroupsData(source: BridgeSource): Promise<GroupsData> {
  const bridgeId = await getCurrentBridgeId(source)
  const [rooms, zones, heyHueRooms, devices, lights, groupedLights, scenes, heyHueScenes, activeHeyHueScenes] = await Promise.all([
    getBridgeGroups(source, 'room'),
    getBridgeGroups(source, 'zone'),
    listRooms(bridgeId),
    getDevices(source),
    getBridgeLights(source),
    getBridgeGroupedLights(source),
    getBridgeScenes(source),
    listHeyHueScenes(),
    getAllActiveHeyHueScenes(),
  ])
  const deviceByLightId = new Map<string, Device>()
  for (const device of devices) {
    const lightRid = device.services?.find((s) => s.rtype === 'light')?.rid
    if (lightRid) deviceByLightId.set(lightRid, device)
  }
  const groupedLightOnById = new Map(groupedLights.map((gl) => [gl.id, Boolean(gl.on?.on)]))

  const activeSceneNameByGroupId = new Map<string, string>()
  for (const scene of scenes) {
    const groupId = scene.group?.rid
    if (!groupId || !scene.status?.active || scene.status.active === 'inactive') continue
    if (!activeSceneNameByGroupId.has(groupId)) activeSceneNameByGroupId.set(groupId, scene.metadata?.name ?? scene.id)
  }
  const heyHueNameById = new Map(heyHueScenes.map((s) => [s.id, s.name]))
  for (const [groupId, sceneId] of activeHeyHueScenes) {
    const name = heyHueNameById.get(sceneId)
    if (name) activeSceneNameByGroupId.set(groupId, name)
  }

  return {
    rooms,
    zones,
    heyHueRooms,
    devices,
    lights: lights.flatMap((light) => {
      const device = deviceByLightId.get(light.id)
      if (!device) return []
      return [{ id: light.id, name: device.metadata?.name ?? `Light ${light.id}` }]
    }),
    groupedLightOnById,
    activeSceneNameByGroupId,
  }
}

export function GroupsView({ source, onRequestApiSandbox }: GroupsViewProps) {
  const { data, error, loading, refetch } = useBridgeResource(source, fetchGroupsData)
  const [activeTab, setActiveTab] = useState<BridgeGroupKind | 'form' | 'heyhueRoom'>(() =>
    loadGroupsTab() === 'zone' ? 'zone' : 'room',
  )
  const changeTab = (next: BridgeGroupKind) => {
    setActiveTab(next)
    saveGroupsTab(next)
    setEditingGroup(null)
  }
  const [newGroupKind, setNewGroupKind] = useState<BridgeGroupKind | null>(null)
  const [editingGroup, setEditingGroup] = useState<{ group: BridgeGroup; kind: BridgeGroupKind } | null>(null)
  const [deletingGroup, setDeletingGroup] = useState<{ group: BridgeGroup; kind: BridgeGroupKind } | null>(null)
  const [deletingHeyHueRoom, setDeletingHeyHueRoom] = useState<Room | null>(null)

  const groups = activeTab === 'zone' ? data?.zones : data?.rooms

  const handleConfirmDeleteHeyHueRoom = async () => {
    if (!deletingHeyHueRoom || !data) return
    const bridgeRoom = deletingHeyHueRoom.bridgeRoomId ? data.rooms.find((r) => r.id === deletingHeyHueRoom.bridgeRoomId) : undefined
    const deviceIds = bridgeRoom?.children?.filter((c) => c.rtype === 'device').map((c) => c.rid) ?? []
    await deleteRoom(deletingHeyHueRoom.id, deviceIds)
    refetch()
  }

  const handleAdd = () => {
    setEditingGroup(null)
    setNewGroupKind(null)
    setActiveTab('form')
  }

  const handleEdit = (group: BridgeGroup, kind: BridgeGroupKind) => {
    setEditingGroup({ group, kind })
    setActiveTab('form')
  }

  const handleCloseForm = () => {
    changeTab(editingGroup?.kind ?? newGroupKind ?? 'room')
  }

  const handleConfirmDelete = async () => {
    if (!deletingGroup) return
    const wasEditing = editingGroup?.group.id === deletingGroup.group.id
    await deleteBridgeGroup(source, deletingGroup.kind, deletingGroup.group.id)
    refetch()
    if (wasEditing) handleCloseForm()
  }

  return (
    <div>
      {loading && !data && <p role="status">Loading rooms and zones…</p>}

      {error && (
        <div role="alert">
          <p>Failed to load rooms/zones: {error.message}</p>
          <button type="button" onClick={refetch}>
            Retry
          </button>
        </div>
      )}

      {data && (
        <>
          <div className="box-tabs">
            <button
              type="button"
              className={activeTab === 'heyhueRoom' ? 'active' : undefined}
              onClick={() => setActiveTab('heyhueRoom')}
            >
              HeyHue rooms
            </button>
            {(['room', 'zone'] as const).map((k) => (
              <button key={k} type="button" className={activeTab === k ? 'active' : undefined} onClick={() => changeTab(k)}>
                {KIND_LABELS[k]}s
              </button>
            ))}
            <button
              type="button"
              className={activeTab === 'form' ? 'active' : undefined}
              onClick={() => {
                if (activeTab !== 'form') handleAdd()
              }}
            >
              {editingGroup ? `Editing: ${editingGroup.group.metadata?.name ?? editingGroup.group.id}` : 'Add group'}
            </button>
          </div>

          {(activeTab === 'room' || activeTab === 'zone') && (
            <div className="content-box">
              <div>
                {(groups ?? []).map((group) => (
                  <GroupEntryRow
                    key={group.id}
                    group={group}
                    kind={activeTab}
                    groupedLightOn={(() => {
                      const groupedLightId = group.services?.find((s) => s.rtype === 'grouped_light')?.rid
                      return groupedLightId ? (data?.groupedLightOnById.get(groupedLightId) ?? false) : false
                    })()}
                    activeSceneName={data?.activeSceneNameByGroupId.get(group.id)}
                    lightIds={resolveGroupLightIds({ id: group.id, rtype: activeTab }, data.rooms, data.zones, data.devices)}
                    source={source}
                    onChanged={refetch}
                    onEdit={() => handleEdit(group, activeTab)}
                    onRequestDelete={() => setDeletingGroup({ group, kind: activeTab })}
                    onRequestApiSandbox={onRequestApiSandbox}
                  />
                ))}
                {(groups ?? []).length === 0 && (
                  <p className="entry-notice entry-notice-neutral">No {KIND_LABELS[activeTab].toLowerCase()}s found on this bridge.</p>
                )}
              </div>
            </div>
          )}

          {activeTab === 'heyhueRoom' && (
            <div className="content-box">
              <div>
                {data.heyHueRooms.map((room) => (
                  <HeyHueRoomEntryRow
                    key={room.id}
                    room={room}
                    bridgeRoom={room.bridgeRoomId ? data.rooms.find((r) => r.id === room.bridgeRoomId) : undefined}
                    groupedLightOnById={data.groupedLightOnById}
                    lightIds={room.bridgeRoomId ? resolveGroupLightIds({ id: room.bridgeRoomId, rtype: 'room' }, data.rooms, [], data.devices) : []}
                    source={source}
                    onChanged={refetch}
                    onRequestDelete={() => setDeletingHeyHueRoom(room)}
                    onRequestApiSandbox={onRequestApiSandbox}
                  />
                ))}
                {data.heyHueRooms.length === 0 && <p className="entry-notice entry-notice-neutral">No HeyHue rooms yet.</p>}
              </div>
            </div>
          )}

          {activeTab === 'form' && (
            <div className="content-box">
              <GroupForm
                source={source}
                devices={data.devices}
                lights={data.lights}
                allRooms={data.rooms}
                kind={editingGroup?.kind ?? newGroupKind}
                editing={editingGroup?.group ?? null}
                onChooseKind={setNewGroupKind}
                onCancelKind={() => setNewGroupKind(null)}
                onClose={handleCloseForm}
                onSaved={() => {
                  refetch()
                  handleCloseForm()
                }}
                onRequestDelete={editingGroup ? () => setDeletingGroup(editingGroup) : undefined}
              />
            </div>
          )}
        </>
      )}

      <ConfirmDeleteGroupDialog
        open={deletingGroup !== null}
        name={deletingGroup ? (deletingGroup.group.metadata?.name ?? deletingGroup.group.id) : ''}
        kindLabel={deletingGroup ? KIND_LABELS[deletingGroup.kind] : ''}
        onCancel={() => setDeletingGroup(null)}
        onConfirm={handleConfirmDelete}
      />

      <RemoveRoomDialog
        open={deletingHeyHueRoom !== null}
        roomName={deletingHeyHueRoom?.name ?? ''}
        onCancel={() => setDeletingHeyHueRoom(null)}
        onConfirm={async () => {
          await handleConfirmDeleteHeyHueRoom()
          setDeletingHeyHueRoom(null)
        }}
      />
    </div>
  )
}

function GroupEntryRow({
  group,
  kind,
  groupedLightOn,
  activeSceneName,
  lightIds,
  source,
  onChanged,
  onEdit,
  onRequestDelete,
  onRequestApiSandbox,
}: {
  group: BridgeGroup
  kind: BridgeGroupKind
  groupedLightOn: boolean
  activeSceneName?: string
  lightIds: string[]
  source: BridgeSource
  onChanged: () => void
  onEdit: () => void
  onRequestDelete: () => void
  onRequestApiSandbox: (input: { resource: string; id?: string }) => void
}) {
  const kindLabel = KIND_LABELS[kind]
  const name = group.metadata?.name ?? `${kindLabel} ${group.id}`
  const archetype = group.metadata?.archetype as RoomArchetype | undefined
  const isDesktop = useMediaQuery('(min-width: 721px)')

  const groupedLightId = group.services?.find((s) => s.rtype === 'grouped_light')?.rid

  const switchSlot = (
    <span className="list-row-switch">
      {groupedLightId && (
        <PowerSwitch
          on={groupedLightOn}
          onToggle={async (nextOn) => {
            await releaseLightsForChange(source, lightIds, { targetId: group.id })
            await setGroupedLightPower(source, groupedLightId, nextOn)
            await new Promise((resolve) => setTimeout(resolve, 400))
            onChanged()
          }}
        />
      )}
    </span>
  )

  const editButton = (
    <button type="button" className="icon-button" aria-label={`Edit ${kindLabel.toLowerCase()}`} onClick={onEdit}>
      ✎
    </button>
  )

  const label = (
    <div className="list-row-label">
      {name}
      {archetype && <span className="entry-label-type"> ({ROOM_ARCHETYPE_LABELS[archetype] ?? archetype})</span>}
    </div>
  )

  const idButton = <ResourceIdButton resource={kind} id={group.id} onRequestApiSandbox={onRequestApiSandbox} />

  const sceneSlot = <span className="list-row-scene">{activeSceneName ?? ''}</span>

  return (
    <div className="list-row-wrap">
      {isDesktop ? (
        <div className="group-row-grid">
          {switchSlot}
          {editButton}
          {label}
          {sceneSlot}
          {idButton}
          <button type="button" className="button-danger list-row-remove" onClick={onRequestDelete}>
            Remove
          </button>
        </div>
      ) : (
        <div className="mobile-row-stack">
          <div className="mobile-row-stack-content">
            <div className="list-row-label-line">
              {switchSlot}
              {editButton}
              {label}
            </div>
            {activeSceneName && <div className="list-row-scene">{activeSceneName}</div>}
            {idButton}
          </div>
          <button type="button" className="icon-button mobile-row-stack-action" aria-label="Remove" onClick={onRequestDelete}>
            ✕
          </button>
        </div>
      )}
    </div>
  )
}

interface RoomReassignment {
  deviceId: string
  deviceName: string
  otherRoomId: string
  otherRoomName: string
  otherRoomChildIds: string[]
}

function HeyHueRoomEntryRow({
  room,
  bridgeRoom,
  groupedLightOnById,
  lightIds,
  source,
  onChanged,
  onRequestDelete,
  onRequestApiSandbox,
}: {
  room: Room
  bridgeRoom: BridgeGroup | undefined
  groupedLightOnById: Map<string, boolean>
  lightIds: string[]
  source: BridgeSource
  onChanged: () => void
  onRequestDelete: () => void
  onRequestApiSandbox: (input: { resource: string; id?: string }) => void
}) {
  const isDesktop = useMediaQuery('(min-width: 721px)')
  const groupedLightId = bridgeRoom?.services?.find((s) => s.rtype === 'grouped_light')?.rid
  const switchSlot = (
    <span className="list-row-switch">
      {groupedLightId && (
        <PowerSwitch
          on={groupedLightOnById.get(groupedLightId) ?? false}
          onToggle={async (nextOn) => {
            await releaseLightsForChange(source, lightIds, { targetId: bridgeRoom?.id })
            await setGroupedLightPower(source, groupedLightId, nextOn)
            await new Promise((resolve) => setTimeout(resolve, 400))
            onChanged()
          }}
        />
      )}
    </span>
  )
  const editButton = (
    <button type="button" className="icon-button" aria-label="Edit HeyHue room" disabled title="Not built yet -- use Overview's own room sidebar for now">
      ✎
    </button>
  )
  const label = <div className="list-row-label">{room.name}</div>
  const idButton = <ResourceIdButton resource="rooms" id={room.id} onRequestApiSandbox={onRequestApiSandbox} />

  return (
    <div className="list-row-wrap">
      {isDesktop ? (
        <div className="list-row-grid">
          {switchSlot}
          {editButton}
          {label}
          {idButton}
          <button type="button" className="button-danger list-row-remove" onClick={onRequestDelete}>
            Remove
          </button>
        </div>
      ) : (
        <div className="mobile-row-stack">
          <div className="mobile-row-stack-content">
            <div className="list-row-label-line">
              {switchSlot}
              {editButton}
              {label}
            </div>
            {idButton}
          </div>
          <button type="button" className="icon-button mobile-row-stack-action" aria-label="Remove" onClick={onRequestDelete}>
            ✕
          </button>
        </div>
      )}
    </div>
  )
}

function GroupForm({
  source,
  devices,
  lights,
  allRooms,
  kind,
  editing,
  onChooseKind,
  onCancelKind,
  onClose,
  onSaved,
  onRequestDelete,
}: {
  source: BridgeSource
  devices: Device[]
  lights: MemberOption[]
  allRooms: BridgeGroup[]
  kind: BridgeGroupKind | null
  editing: BridgeGroup | null
  onChooseKind: (kind: BridgeGroupKind) => void
  onCancelKind?: () => void
  onClose: () => void
  onSaved: () => void
  onRequestDelete?: () => void
}) {
  const kindLabel = kind ? KIND_LABELS[kind] : 'group'
  const initialChildIds = useMemo(() => (editing?.children ?? []).map((child) => child.rid), [editing])
  const [name, setName] = useState(editing ? (editing.metadata?.name ?? `${kindLabel} ${editing.id}`) : '')
  const [archetype, setArchetype] = useState<RoomArchetype>(
    (editing?.metadata?.archetype as RoomArchetype | undefined) ?? 'living_room',
  )
  const [selectedIds, setSelectedIds] = useState<string[]>(initialChildIds)
  const [pendingReassignments, setPendingReassignments] = useState<RoomReassignment[] | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const options: MemberOption[] =
    kind === 'room' ? devices.map((d) => ({ id: d.id, name: d.metadata?.name ?? d.id })) : kind === 'zone' ? lights : []

  const toggleId = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const findRoomReassignments = (): RoomReassignment[] => {
    if (kind !== 'room' || !editing) return []
    const newlyAdded = selectedIds.filter((id) => !initialChildIds.includes(id))
    const reassignments: RoomReassignment[] = []
    for (const deviceId of newlyAdded) {
      const otherRoom = allRooms.find(
        (room) => room.id !== editing.id && (room.children ?? []).some((child) => child.rid === deviceId),
      )
      if (otherRoom) {
        reassignments.push({
          deviceId,
          deviceName: options.find((opt) => opt.id === deviceId)?.name ?? deviceId,
          otherRoomId: otherRoom.id,
          otherRoomName: otherRoom.metadata?.name ?? otherRoom.id,
          otherRoomChildIds: (otherRoom.children ?? []).map((child) => child.rid),
        })
      }
    }
    return reassignments
  }

  const performSave = async (reassignments: RoomReassignment[]) => {
    if (!kind) return
    setSubmitting(true)
    setError(null)
    try {
      if (editing) {
        await updateBridgeGroup(source, kind, editing.id, { name: name.trim(), archetype, childIds: selectedIds })
        await Promise.all(
          reassignments.map((r) =>
            updateBridgeGroup(source, 'room', r.otherRoomId, {
              childIds: r.otherRoomChildIds.filter((id) => id !== r.deviceId),
            }),
          ),
        )
      } else {
        await createBridgeGroup(source, kind, { name: name.trim(), archetype, childIds: selectedIds })
      }
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to ${editing ? 'save' : 'create'} ${kindLabel.toLowerCase()}`)
      setSubmitting(false)
    }
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed || !kind) return

    const reassignments = findRoomReassignments()
    if (reassignments.length > 0) {
      setPendingReassignments(reassignments)
      return
    }
    await performSave([])
  }

  if (!kind) {
    return (
      <div className="group-form">
        <div className="tile-button-row">
          <button type="button" className="tile-button" disabled title="Not built yet -- use Overview's own 'Add room' for now">
            HeyHue room
          </button>
          <button type="button" className="tile-button" onClick={() => onChooseKind('room')}>
            Room
          </button>
          <button type="button" className="tile-button" onClick={() => onChooseKind('zone')}>
            Zone
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="group-form">
      <form onSubmit={handleSubmit} autoComplete="off">
        <label className="field">
          <span>Name</span>
          <input
            type="text"
            name="group-form-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={kind === 'room' ? 'Living room' : 'Downstairs'}
            required
            autoFocus={!editing}
          />
        </label>

        <label className="field">
          <span>Archetype</span>
          <select name="group-form-archetype" value={archetype} onChange={(e) => setArchetype(e.target.value as RoomArchetype)}>
            {ROOM_ARCHETYPES.map((a) => (
              <option key={a} value={a}>
                {ROOM_ARCHETYPE_LABELS[a]}
              </option>
            ))}
          </select>
        </label>

        <fieldset className="field">
          <legend>{kind === 'room' ? 'Devices' : 'Lights'}</legend>
          {options.length === 0 ? (
            <p>No {kind === 'room' ? 'devices' : 'lights'} available.</p>
          ) : (
            <div className="light-checkboxes">
              {options.map((opt) => (
                <label key={opt.id} className="checkbox-row">
                  <input
                    type="checkbox"
                    name={`group-member-${opt.id}`}
                    checked={selectedIds.includes(opt.id)}
                    onChange={() => toggleId(opt.id)}
                  />
                  {opt.name}
                </label>
              ))}
            </div>
          )}
        </fieldset>

        {error && (
          <p role="alert" className="field">
            {error}
          </p>
        )}

        <div className="dialog-actions">
          {editing && onRequestDelete && (
            <button type="button" className="button-danger" onClick={onRequestDelete} disabled={submitting}>
              Delete
            </button>
          )}
          <button type="button" onClick={editing ? onClose : onCancelKind} disabled={submitting}>
            Cancel
          </button>
          <button type="submit" disabled={submitting || !name.trim()}>
            {editing ? (submitting ? 'Saving…' : 'Save') : submitting ? 'Creating…' : `Create ${kindLabel.toLowerCase()}`}
          </button>
        </div>
      </form>

      <ConfirmReassignDialog
        open={pendingReassignments !== null}
        reassignments={pendingReassignments ?? []}
        onCancel={() => setPendingReassignments(null)}
        onConfirm={() => {
          const reassignments = pendingReassignments ?? []
          setPendingReassignments(null)
          void performSave(reassignments)
        }}
      />
    </div>
  )
}

function ConfirmReassignDialog({
  open,
  reassignments,
  onCancel,
  onConfirm,
}: {
  open: boolean
  reassignments: RoomReassignment[]
  onCancel: () => void
  onConfirm: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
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

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <h3>Move to this room?</h3>
      <p className="field-hint">
        A device can only be in one room at a time. Saving will also remove{' '}
        {reassignments.length === 1 ? 'it' : 'these'} from where{' '}
        {reassignments.length === 1 ? "it's" : "they're"} currently assigned:
      </p>
      <ul>
        {reassignments.map((r) => (
          <li key={r.deviceId}>
            {r.deviceName} (currently in {r.otherRoomName})
          </li>
        ))}
      </ul>

      <div className="dialog-actions">
        <button type="button" onClick={() => dialogRef.current?.close()}>
          Cancel
        </button>
        <button
          type="button"
          onClick={() => {
            dialogRef.current?.close()
            onConfirm()
          }}
        >
          Move and save
        </button>
      </div>
    </dialog>
  )
}

function ConfirmDeleteGroupDialog({
  open,
  name,
  kindLabel,
  onCancel,
  onConfirm,
}: {
  open: boolean
  name: string
  kindLabel: string
  onCancel: () => void
  onConfirm: () => Promise<void>
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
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
      // oxlint-disable-next-line react/set-state-in-effect -- resetting for a fresh group each time this opens
      setSubmitting(false)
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
      dialogRef.current?.close()
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to delete the ${kindLabel.toLowerCase()}`)
      setSubmitting(false)
    }
  }

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <h3>Delete {kindLabel.toLowerCase()}?</h3>
      <p className="field-hint">
        Delete "{name}" from the bridge? This removes the grouping itself -- its members stay on the
        bridge, just unassigned from it.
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
          {submitting ? 'Deleting…' : 'Delete'}
        </button>
      </div>
    </dialog>
  )
}

