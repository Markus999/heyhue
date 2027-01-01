import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
} from 'react'
import type { BridgeSource, EntryResourceType, PowerResourceType } from '../lib/bridgeSource'
import {
  activateGroupScene,
  deleteDevice,
  renameEntry,
  setLightBrightnessState,
  setLightColorState,
  setLightColorTempState,
  setLightFunction,
  setLightGradient,
  setLightPowerup,
  setPower,
} from '../lib/bridgeSource'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'
import { releaseLightsForChange, resolveV1GroupForRelease } from '../lib/releaseLights'
import { activeSceneIdFor } from '../lib/groupScenes'
import { colorForState, stateHasColor } from '../lib/sceneColor'
import { useDeviceIds } from '../hooks/useDeviceIds'
import { useLightExtras } from '../hooks/useLightExtras'
import { useSceneSwatches, type SceneSwatch as SceneSwatchState } from '../hooks/useSceneSwatches'
import { type LightOption } from './AddGroupDialog'
import { CopyButton } from './CopyButton'
import { LightEditDialog } from './LightEditDialog'
import { EditGroupDialog } from './EditGroupDialog'
import { LightConfigFields } from './LightConfigFields'
import { PowerSwitch } from './PowerSwitch'

interface NamedEntry {
  name?: string
  type?: string
  state?: {
    on?: boolean
    all_on?: boolean
    reachable?: boolean
    xy?: [number, number]
    ct?: number
    hue?: number
    sat?: number
    bri?: number
    colormode?: string
  }
  action?: { on?: boolean }
  config?: { on?: boolean; reachable?: boolean }
  capabilities?: { control?: { ct?: { min?: number; max?: number } } }
  lights?: string[]
  class?: string
  [key: string]: unknown
}

function isUnreachable(resourceType: EntryResourceType, entry: NamedEntry): boolean {
  if (resourceType === 'lights') return entry.state?.reachable === false
  if (resourceType === 'sensors') return entry.config?.reachable === false
  return false
}

interface NamedEntryListProps {
  items: Record<string, unknown>
  fallbackLabel: string
  resourceType: EntryResourceType
  source: BridgeSource
  scenes?: Record<string, { name?: string; group?: string }>
  activeSceneIds?: Set<string>
  refetchActiveScenes?: () => Promise<void>
  lights?: LightOption[]
  onChanged: () => void
  selectedId?: string | null
  onSelect?: (id: string) => void
  onDeleted?: (id: string) => void
}

function ctRangeFor(entry: NamedEntry): { min: number; max: number } | undefined {
  const range = entry.capabilities?.control?.ct
  return range?.min !== undefined && range?.max !== undefined ? { min: range.min, max: range.max } : undefined
}

function isOn(resourceType: PowerResourceType, entry: NamedEntry): boolean {
  if (resourceType === 'lights') return Boolean(entry.state?.on)
  if (resourceType === 'sensors') return Boolean(entry.config?.on)
  return Boolean(entry.state?.all_on ?? entry.action?.on)
}

function labelFor(entry: NamedEntry, fallbackLabel: string, id: string): string {
  return entry.name && typeof entry.name === 'string' ? entry.name : `${fallbackLabel} ${id}`
}

export function NamedEntryList({
  items,
  fallbackLabel,
  resourceType,
  source,
  scenes,
  activeSceneIds = new Set(),
  refetchActiveScenes = async () => {},
  lights = [],
  onChanged,
  selectedId,
  onSelect,
  onDeleted,
}: NamedEntryListProps) {
  const selectable = Boolean(onSelect)
  const [viewingId, setViewingId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null)
  const [colorPickerId, setColorPickerId] = useState<string | null>(null)
  const [scenePickerGroupId, setScenePickerGroupId] = useState<string | null>(null)
  const sceneSwatches = useSceneSwatches(Object.keys(items), source, resourceType === 'scenes')
  const { extras: lightExtras, refetch: refetchLightExtras } = useLightExtras(
    source,
    resourceType === 'lights',
    Object.keys(items),
  )
  const { deviceIds } = useDeviceIds(
    source,
    resourceType === 'lights' || resourceType === 'sensors',
    resourceType === 'sensors' ? 'sensors' : 'lights',
    Object.keys(items),
  )

  return (
    <div className="entry-list">
      {Object.entries(items).map(([id, item]) => {
        const entry = item as NamedEntry
        const label = labelFor(entry, fallbackLabel, id)
        const selected = selectable && id === selectedId

        const className = ['entry-item', selectable && 'selectable', selected && 'selected']
          .filter(Boolean)
          .join(' ')

        const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
          if (e.key !== 'Enter' && e.key !== ' ') return
          e.preventDefault()
          onSelect?.(id)
        }

        return (
          <div
            key={id}
            className={className}
            onClick={selectable ? () => onSelect?.(id) : undefined}
            onKeyDown={selectable ? handleKeyDown : undefined}
            role={selectable ? 'button' : undefined}
            tabIndex={selectable ? 0 : undefined}
            aria-pressed={selectable ? selected : undefined}
          >
            <div className="entry-header">
              <div className="entry-label">
                {label}
                {resourceType === 'groups' && entry.type && (
                  <span className="entry-label-type"> ({entry.type})</span>
                )}
              </div>
              <div className="entry-header-actions">
                <button
                  type="button"
                  className="icon-button"
                  aria-label={
                    resourceType === 'groups' ? 'Edit group' : resourceType === 'lights' ? 'Edit light' : 'Edit name'
                  }
                  onClick={(e) => {
                    e.stopPropagation()
                    if (resourceType === 'groups') setEditingGroupId(id)
                    else setEditingId(id)
                  }}
                >
                  ⚙
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="View data"
                  onClick={(e) => {
                    e.stopPropagation()
                    setViewingId(id)
                  }}
                >
                  ℹ
                </button>
              </div>
            </div>
            <div className="entry-icons">
              {resourceType === 'scenes' ? (
                <SceneSwatch swatch={sceneSwatches[id]} />
              ) : (
                <PowerSwitch
                  on={isOn(resourceType, entry)}
                  onToggle={async (nextOn) => {
                    await setPower(source, resourceType, id, nextOn)
                    await new Promise((resolve) => setTimeout(resolve, 400))
                    onChanged()
                  }}
                />
              )}
              {resourceType === 'groups' ? (
                <button
                  type="button"
                  className="scene-select-button"
                  aria-label="Select scene"
                  onClick={(e) => {
                    e.stopPropagation()
                    setScenePickerGroupId(id)
                  }}
                >
                  {(() => {
                    const activeId = activeSceneIdFor(id, scenes, activeSceneIds)
                    return activeId ? (scenes?.[activeId]?.name ?? 'Scene') : 'Select scene'
                  })()}
                </button>
              ) : (
                <span className="icon-placeholder" aria-hidden="true" />
              )}
              {resourceType === 'lights' && entry.state && stateHasColor(entry.state) ? (
                <ColorSwatchButton entry={entry} onClick={() => setColorPickerId(id)} />
              ) : (
                <span className="icon-placeholder" aria-hidden="true" />
              )}
            </div>
            {isUnreachable(resourceType, entry) && (
              <p role="alert" className="entry-notice">
                Unreachable
              </p>
            )}
          </div>
        )
      })}

      {viewingId !== null && items[viewingId] !== undefined && (
        <EntryDataOverlay
          title={labelFor(items[viewingId] as NamedEntry, fallbackLabel, viewingId)}
          value={items[viewingId]}
          onClose={() => setViewingId(null)}
        />
      )}

      {editingId !== null && items[editingId] !== undefined && (
        <EditNameDialog
          initialName={labelFor(items[editingId] as NamedEntry, fallbackLabel, editingId)}
          onSubmit={async (name) => {
            await renameEntry(source, resourceType, editingId, name)
            await new Promise((resolve) => setTimeout(resolve, 400))
            onChanged()
          }}
          onDelete={
            (resourceType === 'lights' || resourceType === 'sensors') && deviceIds[editingId]
              ? async () => {
                  await deleteDevice(source, deviceIds[editingId])
                  await new Promise((resolve) => setTimeout(resolve, 400))
                  onChanged()
                }
              : undefined
          }
          deleteLabel="Remove device"
          deleteWarning={`Remove "${labelFor(items[editingId] as NamedEntry, fallbackLabel, editingId)}" from the bridge? This deletes the physical device itself -- not just this entry -- including any other readings it bundles (e.g. a motion sensor's temperature/light-level siblings). It'll need to be paired again from scratch to come back.`}
          lightConfig={
            resourceType === 'lights' && lightExtras[editingId]
              ? {
                  initialFunction: lightExtras[editingId]?.function,
                  initialPowerupPreset: lightExtras[editingId]?.powerup?.preset,
                  onPickFunction: async (fn) => {
                    const v2Id = lightExtras[editingId]?.v2Id
                    if (!v2Id) return
                    await setLightFunction(source, v2Id, fn)
                    await refetchLightExtras()
                  },
                  onPickPowerup: async (powerup) => {
                    const v2Id = lightExtras[editingId]?.v2Id
                    if (!v2Id) return
                    await setLightPowerup(source, v2Id, powerup)
                    await refetchLightExtras()
                  },
                }
              : undefined
          }
          onClose={() => setEditingId(null)}
        />
      )}

      {editingGroupId !== null && items[editingGroupId] !== undefined && (
        <EditGroupDialog
          groupId={editingGroupId}
          initialName={labelFor(items[editingGroupId] as NamedEntry, fallbackLabel, editingGroupId)}
          initialType={(items[editingGroupId] as NamedEntry).type ?? 'LightGroup'}
          initialClass={(items[editingGroupId] as NamedEntry).class}
          initialLightIds={(items[editingGroupId] as NamedEntry).lights ?? []}
          initialSceneId={activeSceneIdFor(editingGroupId, scenes, activeSceneIds)}
          lights={lights}
          scenes={scenes ?? {}}
          source={source}
          onSaved={() => {
            void refetchActiveScenes()
            onChanged()
          }}
          onDeleted={() => {
            onDeleted?.(editingGroupId)
            onChanged()
          }}
          onClose={() => setEditingGroupId(null)}
        />
      )}

      {colorPickerId !== null && items[colorPickerId] !== undefined && (
        <LightEditDialog
          open
          initialHue={(items[colorPickerId] as NamedEntry).state?.hue ?? 0}
          initialSat={(items[colorPickerId] as NamedEntry).state?.sat ?? 254}
          initialCt={(items[colorPickerId] as NamedEntry).state?.ct ?? 366}
          initialBri={(items[colorPickerId] as NamedEntry).state?.bri ?? 254}
          initialColorMode={(items[colorPickerId] as NamedEntry).state?.colormode}
          ctRange={ctRangeFor(items[colorPickerId] as NamedEntry)}
          gradient={lightExtras[colorPickerId]?.gradient}
          onPickColor={async (hue, sat) => {
            await setLightColorState(source, colorPickerId, hue, sat)
            await new Promise((resolve) => setTimeout(resolve, 400))
            onChanged()
          }}
          onPickColorTemp={async (mirek) => {
            await setLightColorTempState(source, colorPickerId, mirek)
            await new Promise((resolve) => setTimeout(resolve, 400))
            onChanged()
          }}
          onPickBrightness={async (bri) => {
            await setLightBrightnessState(source, colorPickerId, bri)
            await new Promise((resolve) => setTimeout(resolve, 400))
            onChanged()
          }}
          onPickGradient={async (points, gradientMode) => {
            const v2Id = lightExtras[colorPickerId]?.v2Id
            if (!v2Id) return
            await setLightGradient(source, v2Id, points, gradientMode)
            await new Promise((resolve) => setTimeout(resolve, 400))
            await refetchLightExtras()
            onChanged()
          }}
          onClose={() => setColorPickerId(null)}
        />
      )}

      {scenePickerGroupId !== null && scenes && (
        <ScenePickerOverlay
          scenes={scenes}
          onPick={async (sceneId) => {
            const release = await resolveV1GroupForRelease(source, scenePickerGroupId, (items[scenePickerGroupId] as NamedEntry | undefined)?.lights ?? [])
            await releaseLightsForChange(source, release.lightIds, { targetId: release.targetId })
            await activateGroupScene(source, scenePickerGroupId, sceneId)
            await new Promise((resolve) => setTimeout(resolve, 400))
            await refetchActiveScenes()
            onChanged()
          }}
          onClose={() => setScenePickerGroupId(null)}
        />
      )}

    </div>
  )
}

function ColorSwatchButton({ entry, onClick }: { entry: NamedEntry; onClick: () => void }) {
  const color = entry.state ? colorForState(entry.state) : null
  return (
    <button
      type="button"
      className="icon-button color-swatch-button"
      style={color ? { background: color } : undefined}
      aria-label="Change color"
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
    />
  )
}

function SceneSwatch({ swatch }: { swatch: SceneSwatchState | undefined }) {
  const color = swatch?.status === 'ready' ? swatch.color : null
  return (
    <span
      className={`scene-swatch${color ? '' : ' scene-swatch-empty'}`}
      style={color ? { background: color } : undefined}
      aria-hidden="true"
    />
  )
}

function ScenePickerOverlay({
  scenes,
  onPick,
  onClose,
}: {
  scenes: Record<string, { name?: string }>
  onPick: (sceneId: string) => Promise<void>
  onClose: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [pickingId, setPickingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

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

  const handlePick = async (sceneId: string) => {
    setError(null)
    setPickingId(sceneId)
    try {
      await onPick(sceneId)
      dialogRef.current?.close()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply scene')
      setPickingId(null)
    }
  }

  const entries = Object.entries(scenes).sort(([, a], [, b]) =>
    (a.name ?? '').localeCompare(b.name ?? ''),
  )

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <h3>Select scene</h3>

      <div className="add-light-menu scene-picker-menu">
        {entries.map(([id, scene]) => (
          <button
            type="button"
            key={id}
            className="add-light-option"
            disabled={pickingId !== null}
            onClick={() => void handlePick(id)}
          >
            <span className="add-light-option-title">
              {scene.name ?? `Scene ${id}`}
              {pickingId === id ? '…' : ''}
            </span>
          </button>
        ))}
        {entries.length === 0 && <p className="entry-notice entry-notice-neutral">No scenes found.</p>}
      </div>

      {error && (
        <p role="alert" className="field">
          {error}
        </p>
      )}

      <div className="dialog-actions">
        <button type="button" onClick={() => dialogRef.current?.close()}>
          Cancel
        </button>
      </div>
    </dialog>
  )
}

function EntryDataOverlay({
  title,
  value,
  onClose,
}: {
  title: string
  value: unknown
  onClose: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    dialogRef.current?.showModal()
  }, [])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    dialog.addEventListener('close', onClose)
    return () => dialog.removeEventListener('close', onClose)
  }, [onClose])

  const handleClick = (e: MouseEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) dialog.close()
  }

  return (
    <dialog ref={dialogRef} className="entry-data-dialog" onClick={handleClick}>
      <div className="data-box-header">
        <h3>{title}</h3>
        <CopyButton getText={() => JSON.stringify(value, null, 2)} />
      </div>
      <pre>{JSON.stringify(value, null, 2)}</pre>
    </dialog>
  )
}

function EditNameDialog({
  initialName,
  onSubmit,
  onDelete,
  deleteLabel = 'Delete',
  deleteWarning,
  lightConfig,
  onClose,
}: {
  initialName: string
  onSubmit: (name: string) => Promise<void>
  onDelete?: () => Promise<void>
  deleteLabel?: string
  deleteWarning?: string
  lightConfig?: {
    initialFunction?: string
    initialPowerupPreset?: string
    onPickFunction: (fn: string) => Promise<void>
    onPickPowerup: (powerup: Record<string, unknown>) => Promise<void>
  }
  onClose: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState(initialName)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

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

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return

    setSubmitting(true)
    setError(null)
    try {
      await onSubmit(trimmed)
      dialogRef.current?.close()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to rename')
      setSubmitting(false)
    }
  }

  const handleDelete = async () => {
    if (!onDelete) return
    if (!window.confirm(deleteWarning ?? `Delete "${initialName}"? This cannot be undone.`)) return

    setSubmitting(true)
    setError(null)
    try {
      await onDelete()
      dialogRef.current?.close()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete')
      setSubmitting(false)
    }
  }

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <form onSubmit={handleSubmit}>
        <h3>{lightConfig ? 'Edit light' : 'Rename'}</h3>

        <label className="field">
          <span>Name</span>
          <input
            type="text"
            name="rename-entry-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            autoFocus
          />
        </label>

        {lightConfig && (
          <LightConfigFields
            initialFunction={lightConfig.initialFunction}
            initialPowerupPreset={lightConfig.initialPowerupPreset}
            onPickFunction={lightConfig.onPickFunction}
            onPickPowerup={lightConfig.onPickPowerup}
          />
        )}

        {error && (
          <p role="alert" className="field">
            {error}
          </p>
        )}

        <div className="dialog-actions">
          {onDelete && (
            <button
              type="button"
              className="button-danger"
              onClick={handleDelete}
              disabled={submitting}
            >
              {deleteLabel}
            </button>
          )}
          <button type="button" onClick={() => dialogRef.current?.close()} disabled={submitting}>
            Cancel
          </button>
          <button type="submit" disabled={submitting || !name.trim()}>
            {submitting ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
