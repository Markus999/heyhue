import { useEffect, useRef, useState, type MouseEvent } from 'react'
import {
  materializeSceneForTarget,
  resolveGroupLightIds,
  type BridgeGroup,
  type BridgeLightRef,
  type BridgeScene,
  type BridgeSource,
  type Device,
  type SceneAction,
} from '../lib/bridgeSource'
import { reconcileSceneFamilies, type SceneFamily } from '../api/hueSceneFamilies'
import type { HeyHueScene } from '../api/hueHeyHueScenes'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'

export function sceneFamilyIncompatibleWithTarget(
  family: SceneFamily,
  scenes: BridgeScene[],
  target: { id: string; rtype: 'room' | 'zone' | 'bridge_home' },
  rooms: BridgeGroup[],
  zones: BridgeGroup[],
  devices: Device[],
  lights: BridgeLightRef[],
): boolean {
  const template = scenes.find((s) => family.memberSceneIds.includes(s.id))
  const needsGradient = ((template?.actions as SceneAction[] | undefined) ?? []).some((a) => a.action?.gradient !== undefined)
  if (!needsGradient) return false
  const lightIds = resolveGroupLightIds(target, rooms, zones, devices)
  const hasGradientLight = lightIds.some((rid) => lights.find((l) => l.id === rid)?.gradient !== undefined)
  return !hasGradientLight
}

interface ScenePickerProps {
  source: BridgeSource
  families: SceneFamily[]
  scenes: BridgeScene[]
  target: { id: string; rtype: 'room' | 'zone' | 'bridge_home' }
  rooms: BridgeGroup[]
  zones: BridgeGroup[]
  devices: Device[]
  lights: BridgeLightRef[]
  value: string | null
  name?: string
  'aria-label'?: string
  onFamiliesChange: (families: SceneFamily[]) => void
  onChange: (sceneId: string | null) => void
}

export async function resolveSceneForTarget(
  source: BridgeSource,
  familyId: string,
  families: SceneFamily[],
  scenes: BridgeScene[],
  target: { id: string; rtype: 'room' | 'zone' | 'bridge_home' },
  rooms: BridgeGroup[],
  zones: BridgeGroup[],
  devices: Device[],
): Promise<{ sceneId: string; families: SceneFamily[] } | null> {
  const family = families.find((f) => f.id === familyId)
  if (!family) return null

  const existingMember = scenes.find((s) => family.memberSceneIds.includes(s.id) && s.group?.rid === target.id)
  if (existingMember) return { sceneId: existingMember.id, families }

  const template = scenes.find((s) => family.memberSceneIds.includes(s.id))
  if (!template) return null

  const newSceneId = await materializeSceneForTarget(source, template, target, rooms, zones, devices)
  const updatedFamilies = await reconcileSceneFamilies([{ id: newSceneId, name: family.name }])
  return { sceneId: newSceneId, families: updatedFamilies }
}

export function ScenePicker({
  source,
  families,
  scenes,
  target,
  rooms,
  zones,
  devices,
  lights,
  value,
  name,
  'aria-label': ariaLabel,
  onFamiliesChange,
  onChange,
}: ScenePickerProps) {
  const [materializing, setMaterializing] = useState(false)

  const sortedFamilies = [...families].sort((a, b) => a.name.localeCompare(b.name))
  const currentFamily = value ? families.find((f) => f.memberSceneIds.includes(value)) : undefined
  const unknownCurrentScene = value && !currentFamily ? scenes.find((s) => s.id === value) : undefined

  const handleChange = async (familyId: string) => {
    if (!familyId) {
      onChange(null)
      return
    }
    setMaterializing(true)
    try {
      const result = await resolveSceneForTarget(source, familyId, families, scenes, target, rooms, zones, devices)
      if (!result) return
      onFamiliesChange(result.families)
      onChange(result.sceneId)
    } finally {
      setMaterializing(false)
    }
  }

  return (
    <select
      name={name}
      aria-label={ariaLabel}
      value={currentFamily?.id ?? (unknownCurrentScene ? '__unknown__' : '')}
      disabled={materializing}
      onChange={(e) => void handleChange(e.target.value)}
    >
      <option value="">{materializing ? 'Creating…' : 'Choose a scene...'}</option>
      {unknownCurrentScene && (
        <option value="__unknown__" disabled>
          {unknownCurrentScene.metadata?.name ?? unknownCurrentScene.id}
        </option>
      )}
      {sortedFamilies.map((family) => {
        const incompatible = sceneFamilyIncompatibleWithTarget(family, scenes, target, rooms, zones, devices, lights)
        return (
          <option key={family.id} value={family.id} disabled={incompatible}>
            {incompatible ? `${family.name} (needs a gradient light)` : family.name}
          </option>
        )
      })}
    </select>
  )
}

export interface SceneOverlayPickerProps {
  families: SceneFamily[]
  scenes: BridgeScene[]
  heyHueScenes: HeyHueScene[]
  target: { id: string; rtype: 'room' | 'zone' | 'bridge_home' }
  rooms: BridgeGroup[]
  zones: BridgeGroup[]
  devices: Device[]
  lights: BridgeLightRef[]
  onPickFamily: (familyId: string) => void
  onPickNative: (sceneId: string) => void
  onClose: () => void
}

export function SceneOverlayPicker({
  families,
  scenes,
  heyHueScenes,
  target,
  rooms,
  zones,
  devices,
  lights,
  onPickFamily,
  onPickNative,
  onClose,
}: SceneOverlayPickerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [filter, setFilter] = useState('')
  const [picking, setPicking] = useState<string | null>(null)

  useEffect(() => {
    dialogRef.current?.showModal()
  }, [])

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

  const normalizedFilter = filter.trim().toLowerCase()
  const matches = (name: string) => !normalizedFilter || name.toLowerCase().includes(normalizedFilter)

  const familyRows = [...families]
    .filter((f) => matches(f.name))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((family) => {
      const incompatible = sceneFamilyIncompatibleWithTarget(family, scenes, target, rooms, zones, devices, lights)
      const isActive = scenes.some(
        (s) =>
          family.memberSceneIds.includes(s.id) &&
          s.group?.rid === target.id &&
          s.status?.active &&
          s.status.active !== 'inactive',
      )
      return { id: family.id, label: incompatible ? `${family.name} (needs a gradient light)` : family.name, disabled: !!incompatible, isActive }
    })

  const nativeRows = [...heyHueScenes].filter((s) => matches(s.name)).sort((a, b) => a.name.localeCompare(b.name))

  const handlePickFamily = (id: string) => {
    setPicking(id)
    onPickFamily(id)
    dialogRef.current?.close()
  }
  const handlePickNative = (id: string) => {
    setPicking(id)
    onPickNative(id)
    dialogRef.current?.close()
  }

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <h3>Choose a scene</h3>
      <input
        type="search"
        name="scene-overlay-filter"
        className="scene-overlay-filter"
        placeholder="Filter scenes…"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        autoFocus
        aria-label="Filter scenes"
      />
      <div className="add-light-menu scene-picker-menu">
        {nativeRows.length > 0 && (
          <>
            <p className="scene-overlay-section">HeyHue scenes</p>
            {nativeRows.map((scene) => (
              <button
                type="button"
                key={scene.id}
                className="add-light-option"
                disabled={picking !== null}
                onClick={() => handlePickNative(scene.id)}
              >
                <span className="add-light-option-title">
                  {scene.name}
                  {picking === scene.id ? '…' : ''}
                </span>
              </button>
            ))}
          </>
        )}
        {familyRows.length > 0 && (
          <>
            <p className="scene-overlay-section">Hue scenes</p>
            {familyRows.map((row) => (
              <button
                type="button"
                key={row.id}
                className="add-light-option"
                disabled={row.disabled || picking !== null}
                style={row.isActive ? { backgroundColor: 'var(--accent-soft)' } : undefined}
                onClick={() => handlePickFamily(row.id)}
              >
                <span className="add-light-option-title">
                  {row.label}
                  {picking === row.id ? '…' : ''}
                </span>
              </button>
            ))}
          </>
        )}
        {familyRows.length === 0 && nativeRows.length === 0 && (
          <p className="entry-notice entry-notice-neutral">No scenes match.</p>
        )}
      </div>
      <div className="dialog-actions">
        <button type="button" onClick={() => dialogRef.current?.close()}>
          Cancel
        </button>
      </div>
    </dialog>
  )
}
