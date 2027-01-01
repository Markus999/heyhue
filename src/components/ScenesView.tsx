import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import { useBridgeResource } from '../hooks/useBridgeResource'
import { useMediaQuery } from '../hooks/useMediaQuery'
import {
  buildActionsFromCurrentState,
  createBridgeScene,
  deleteBridgeScene,
  getBridgeEntertainmentServices,
  getBridgeGroups,
  getBridgeLights,
  getBridgeScenes,
  getCurrentBridgeId,
  getDevices,
  recallBridgeScene,
  renameBridgeScene,
  representativeSceneBrightness,
  resolveGroupLightIds,
  scaleBridgeSceneBrightness,
  setBridgeSceneDynamics,
  setBridgeSceneLightAction,
  updateBridgeSceneWithCurrentState,
  type BridgeEntertainmentService,
  type BridgeGroup,
  type BridgeLightRef,
  type BridgeScene,
  type BridgeSource,
  type Device,
  type SceneAction,
} from '../lib/bridgeSource'
import {
  activateHeyHueScene,
  createHeyHueScene,
  deactivateHeyHueScene,
  deleteHeyHueScene,
  deleteSceneOverride,
  getActiveTargetsForHeyHueScene,
  getSceneOverride,
  isHeyHueSceneActive,
  listHeyHueScenes,
  recordOneShotHeyHueScene,
  setSceneOverride,
  updateHeyHueScene,
  type HeyHueScene,
} from '../api/hueHeyHueScenes'
import { isReleaseTargetType, releaseLightsForChange } from '../lib/releaseLights'
import { listDevicePositions, type DevicePosition } from '../api/hueDevicePositions'
import { listRooms, type Room } from '../api/hueRooms'
import {
  dismissScenesHueNativeNotice,
  loadScenesHueNativeNoticeDismissed,
  loadScenesTab,
  loadUnitSystem,
  saveScenesTab,
} from '../lib/storage'
import { celsiusStringToInputValue, celsiusToDisplayValue, inputValueToCelsiusString, temperatureUnitLabel } from '../lib/units'
import type { UnitSystem } from '../lib/storage'
import { ColorModePicker, type RgbColor } from './ColorModePicker'
import { ColorStopListEditor } from './ColorStopListEditor'
import { GradientWheelPicker } from './GradientWheelPicker'
import { SceneTargetPicker, type SceneTargetSelection } from './SceneTargetPicker'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'
import { MarqueeText } from './MarqueeText'
import { TimeSlotPicker } from './TimeSlotPicker'
import { formatTime } from '../lib/switchTimeBased'
import { getSettings, type Settings } from '../api/hueSettings'
import {
  colorForState,
  colorForStateRgb,
  rgbToCss,
  rgbToXy,
  sceneLightStatesFromV2Actions,
  swatchColorForScene,
  xyToRgb,
  type V2SceneAction,
} from '../lib/sceneColor'
import { isDynamicEffect, resolveEffect, type ColorStop, type Effect } from '../lib/sceneEffects'
import {
  buildRoomSelectorContext,
  resolveSelectorsInSequence,
  rotatorCatchUpHits,
  type Selector,
  type SelectorCapability,
  type SelectorResource,
} from '../lib/sceneSelectors'
import { applyNativeSceneOnce, parseSceneContent, resolveSceneRules, speedToTickIntervalMs, type SceneRule } from '../lib/sceneApply'
import type { Modifier } from '../lib/sceneModifiers'
import { GRADIENT_STYLES, type GradientStyle } from '../lib/gradientStyles'
import { ResourceIdButton } from './ResourceIdButton'

interface ScenesViewProps {
  source: BridgeSource
  onRequestApiSandbox: (input: { resource: string; id?: string }) => void
}

interface ScenesData {
  scenes: BridgeScene[]
  groupNames: Map<string, string>
  rooms: BridgeGroup[]
  zones: BridgeGroup[]
  devices: Device[]
  lights: BridgeLightRef[]
  positions: DevicePosition[]
}

async function fetchScenesData(source: BridgeSource): Promise<ScenesData> {
  const [scenes, rooms, zones, devices, lights, positions] = await Promise.all([
    getBridgeScenes(source),
    getBridgeGroups(source, 'room'),
    getBridgeGroups(source, 'zone'),
    getDevices(source),
    getBridgeLights(source),
    listDevicePositions(),
  ])
  const groupNames = new Map<string, string>()
  for (const room of rooms) groupNames.set(room.id, room.metadata?.name ?? room.id)
  for (const zone of zones) groupNames.set(zone.id, zone.metadata?.name ?? zone.id)
  return { scenes, groupNames, rooms, zones, devices, lights, positions }
}

function groupLabelFor(scene: BridgeScene, groupNames: Map<string, string>): string {
  if (!scene.group) return 'Other'
  if (scene.group.rtype === 'bridge_home') return 'All lamps'
  return groupNames.get(scene.group.rid) ?? scene.group.rid
}

type EditingTarget = { kind: 'hue'; scene: BridgeScene } | { kind: 'heyhue'; scene: HeyHueScene } | null

export function ScenesView({ source, onRequestApiSandbox }: ScenesViewProps) {
  const { data, error, loading, refetch } = useBridgeResource(source, fetchScenesData)

  const [heyHueScenes, setHeyHueScenes] = useState<HeyHueScene[]>([])
  const [heyHueScenesLoading, setHeyHueScenesLoading] = useState(true)
  const refetchHeyHueScenes = useCallback(async () => {
    setHeyHueScenesLoading(true)
    try {
      setHeyHueScenes(await listHeyHueScenes())
    } finally {
      setHeyHueScenesLoading(false)
    }
  }, [])
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- fetching HeyHue's own scenes on mount is intentional here
    void refetchHeyHueScenes()
  }, [refetchHeyHueScenes])

  const [activeTab, setActiveTab] = useState<'heyhue' | 'hue' | 'form'>(() => (loadScenesTab() === 'hue' ? 'hue' : 'heyhue'))
  const [editingTarget, setEditingTarget] = useState<EditingTarget>(null)
  const [addKind, setAddKind] = useState<'heyhue' | 'hue' | null>(null)
  const [hueNoticeDismissed, setHueNoticeDismissed] = useState(loadScenesHueNativeNoticeDismissed)
  const [deletingTarget, setDeletingTarget] = useState<EditingTarget>(null)

  const changeTab = (id: 'heyhue' | 'hue') => {
    setActiveTab(id)
    saveScenesTab(id)
    setEditingTarget(null)
  }
  const handleAdd = () => {
    setEditingTarget(null)
    setAddKind(null)
    setActiveTab('form')
  }
  const handleEdit = (scene: BridgeScene) => {
    setEditingTarget({ kind: 'hue', scene })
    setActiveTab('form')
  }
  const handleEditHeyHue = (scene: HeyHueScene) => {
    setEditingTarget({ kind: 'heyhue', scene })
    setActiveTab('form')
  }
  const handleCloseForm = () => {
    changeTab(editingTarget?.kind ?? 'heyhue')
  }
  const handleSceneCreated = (scene: BridgeScene) => {
    refetch()
    setEditingTarget({ kind: 'hue', scene })
  }
  const handleHeyHueSceneCreated = (scene: HeyHueScene) => {
    void refetchHeyHueScenes()
    setEditingTarget({ kind: 'heyhue', scene })
  }

  const handleDismissHueNotice = () => {
    dismissScenesHueNativeNotice()
    setHueNoticeDismissed(true)
  }

  const sortedScenes = useMemo(
    () => [...(data?.scenes ?? [])].sort((a, b) => (a.metadata?.name ?? '').localeCompare(b.metadata?.name ?? '')),
    [data],
  )

  const scenesByGroup = useMemo(() => {
    if (!data) return []
    const buckets = new Map<string, BridgeScene[]>()
    for (const scene of sortedScenes) {
      const label = groupLabelFor(scene, data.groupNames)
      const bucket = buckets.get(label)
      if (bucket) bucket.push(scene)
      else buckets.set(label, [scene])
    }
    return [...buckets.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [data, sortedScenes])

  return (
    <div>
      {loading && !data && <p role="status">Loading scenes…</p>}

      {error && (
        <div role="alert">
          <p>Failed to load scenes: {error.message}</p>
          <button type="button" onClick={refetch}>
            Retry
          </button>
        </div>
      )}

      {data && (
        <>
          <div className="box-tabs">
            <button type="button" className={activeTab === 'heyhue' ? 'active' : undefined} onClick={() => changeTab('heyhue')}>
              HeyHue
            </button>
            <button type="button" className={activeTab === 'hue' ? 'active' : undefined} onClick={() => changeTab('hue')}>
              Hue
            </button>
            <button
              type="button"
              className={activeTab === 'form' ? 'active' : undefined}
              onClick={() => {
                if (activeTab !== 'form') handleAdd()
              }}
            >
              {editingTarget
                ? `Editing: ${editingTarget.kind === 'hue' ? (editingTarget.scene.metadata?.name ?? editingTarget.scene.id) : editingTarget.scene.name}`
                : 'Add Scene'}
            </button>
            {!hueNoticeDismissed && (
              <div className="automations-notice">
                <MarqueeText text="These are two different kinds of scenes -- a real Hue scene only ever belongs to one room or zone, a HeyHue one doesn't have to." />
                <button type="button" className="icon-button automations-notice-dismiss" aria-label="Dismiss" onClick={handleDismissHueNotice}>
                  ✕
                </button>
              </div>
            )}
          </div>

          {activeTab === 'heyhue' && (
            <div className="content-box">
              {heyHueScenesLoading && heyHueScenes.length === 0 && <p role="status">Loading…</p>}
              {heyHueScenes.map((scene) => (
                <HeyHueSceneEntryRow
                  key={scene.id}
                  scene={scene}
                  onEdit={handleEditHeyHue}
                  onRequestDelete={(s) => setDeletingTarget({ kind: 'heyhue', scene: s })}
                  onRequestApiSandbox={onRequestApiSandbox}
                />
              ))}
              {!heyHueScenesLoading && heyHueScenes.length === 0 && <p className="entry-notice entry-notice-neutral">No HeyHue scenes yet.</p>}
            </div>
          )}

          {activeTab === 'hue' &&
            (sortedScenes.length === 0 ? (
              <div className="content-box">
                <p className="entry-notice entry-notice-neutral">No scenes found on this bridge.</p>
              </div>
            ) : (
              <div className="device-categories">
                {scenesByGroup.map(([label, scenes]) => (
                  <section key={label} className="device-category">
                    <div className="box-tabs">
                      <button type="button" className="active" disabled>
                        {label}
                      </button>
                    </div>
                    <div className="content-box">
                      {scenes.map((scene) => (
                        <SceneEntryRow
                          key={scene.id}
                          scene={scene}
                          groupNames={data.groupNames}
                          onEdit={handleEdit}
                          onRequestDelete={(s) => setDeletingTarget({ kind: 'hue', scene: s })}
                          onRequestApiSandbox={onRequestApiSandbox}
                        />
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            ))}

          {activeTab === 'form' && (
            <div className="content-box">
              {editingTarget?.kind === 'hue' ? (
                <SceneEditForm
                  scene={editingTarget.scene}
                  groupName={groupLabelFor(editingTarget.scene, data.groupNames)}
                  rooms={data.rooms}
                  zones={data.zones}
                  devices={data.devices}
                  lights={data.lights}
                  source={source}
                  onClose={handleCloseForm}
                  onChanged={refetch}
                  onRequestDelete={() => editingTarget && setDeletingTarget(editingTarget)}
                />
              ) : editingTarget?.kind === 'heyhue' ? (
                <HeyHueSceneEditForm
                  scene={editingTarget.scene}
                  rooms={data.rooms}
                  zones={data.zones}
                  devices={data.devices}
                  lights={data.lights}
                  positions={data.positions}
                  source={source}
                  onClose={handleCloseForm}
                  onChanged={refetchHeyHueScenes}
                  onRequestDelete={() => editingTarget && setDeletingTarget(editingTarget)}
                />
              ) : addKind === null ? (
                <div className="group-form">
                  <div className="tile-button-row">
                    <button type="button" className="tile-button" onClick={() => setAddKind('heyhue')}>
                      HeyHue
                    </button>
                    <button type="button" className="tile-button" onClick={() => setAddKind('hue')}>
                      Hue
                    </button>
                  </div>
                </div>
              ) : addKind === 'hue' ? (
                <AddSceneForm
                  rooms={data.rooms}
                  zones={data.zones}
                  devices={data.devices}
                  lights={data.lights}
                  source={source}
                  onClose={() => setAddKind(null)}
                  onCreated={handleSceneCreated}
                />
              ) : (
                <AddHeyHueSceneForm onClose={() => setAddKind(null)} onCreated={handleHeyHueSceneCreated} />
              )}
            </div>
          )}
        </>
      )}

      <ConfirmDeleteSceneDialog
        open={deletingTarget !== null}
        name={
          deletingTarget
            ? deletingTarget.kind === 'hue'
              ? (deletingTarget.scene.metadata?.name ?? `Scene ${deletingTarget.scene.id}`)
              : deletingTarget.scene.name
            : ''
        }
        onCancel={() => setDeletingTarget(null)}
        onConfirm={async () => {
          if (!deletingTarget) return
          const wasEditing = editingTarget?.kind === deletingTarget.kind && editingTarget.scene.id === deletingTarget.scene.id
          if (deletingTarget.kind === 'hue') {
            await deleteBridgeScene(source, deletingTarget.scene.id)
            refetch()
          } else {
            await deleteHeyHueScene(deletingTarget.scene.id)
            void refetchHeyHueScenes()
          }
          setDeletingTarget(null)
          if (wasEditing) handleCloseForm()
        }}
      />
    </div>
  )
}

function AddSceneForm({
  rooms,
  zones,
  devices,
  lights,
  source,
  onClose,
  onCreated,
}: {
  rooms: BridgeGroup[]
  zones: BridgeGroup[]
  devices: Device[]
  lights: BridgeLightRef[]
  source: BridgeSource
  onClose: () => void
  onCreated: (scene: BridgeScene) => void
}) {
  const [name, setName] = useState('')
  const [groupSelection, setGroupSelection] = useState('')
  const [selectedLightIds, setSelectedLightIds] = useState<Set<string>>(new Set())
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [groupRtype, groupId] = groupSelection.includes(':')
    ? (groupSelection.split(':') as [groupRtype: 'room' | 'zone', groupId: string])
    : [null, null]

  const memberLightIds = useMemo(
    () => (groupRtype && groupId ? resolveGroupLightIds({ id: groupId, rtype: groupRtype }, rooms, zones, devices) : []),
    [groupRtype, groupId, rooms, zones, devices],
  )

  useEffect(() => {
    setSelectedLightIds(new Set(memberLightIds))
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [groupSelection])

  const toggleLight = (lightId: string) => {
    setSelectedLightIds((prev) => {
      const next = new Set(prev)
      if (next.has(lightId)) next.delete(lightId)
      else next.add(lightId)
      return next
    })
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed || !groupRtype || !groupId || selectedLightIds.size === 0) return

    setSubmitting(true)
    setError(null)
    try {
      const lightIds = [...selectedLightIds]
      const actions = buildActionsFromCurrentState(lightIds, lights)
      const id = await createBridgeScene(source, { name: trimmed, groupId, groupRtype, actions })
      onCreated({ id, metadata: { name: trimmed }, group: { rid: groupId, rtype: groupRtype }, actions })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create scene')
      setSubmitting(false)
    }
  }

  return (
    <form className="scene-edit-form" onSubmit={handleSubmit}>
      <label className="field">
        <span>Name</span>
        <input type="text" name="add-scene-name" value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
      </label>

      <label className="field">
        <span>Group</span>
        <select name="add-scene-group" value={groupSelection} onChange={(e) => setGroupSelection(e.target.value)} required>
          <option value="">Choose a room or zone…</option>
          {rooms.length > 0 && (
            <optgroup label="Rooms">
              {rooms.map((room) => (
                <option key={room.id} value={`room:${room.id}`}>
                  {room.metadata?.name ?? room.id}
                </option>
              ))}
            </optgroup>
          )}
          {zones.length > 0 && (
            <optgroup label="Zones">
              {zones.map((zone) => (
                <option key={zone.id} value={`zone:${zone.id}`}>
                  {zone.metadata?.name ?? zone.id}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </label>

      {groupSelection && (
        <fieldset className="field">
          <legend>Lights</legend>
          {memberLightIds.length === 0 ? (
            <p className="field-hint">This room/zone has no lights.</p>
          ) : (
            memberLightIds.map((lightId) => (
              <label key={lightId} className="checkbox-row">
                <input type="checkbox" checked={selectedLightIds.has(lightId)} onChange={() => toggleLight(lightId)} />
                {lights.find((l) => l.id === lightId)?.metadata?.name ?? lightId}
              </label>
            ))
          )}
          <p className="field-hint">Each included light starts out exactly as it currently is -- adjust colors and brightness afterward.</p>
        </fieldset>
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
        <button type="submit" disabled={submitting || !name.trim() || !groupSelection || selectedLightIds.size === 0}>
          {submitting ? 'Creating…' : 'Create'}
        </button>
      </div>
    </form>
  )
}

function AddHeyHueSceneForm({ onClose, onCreated }: { onClose: () => void; onCreated: (scene: HeyHueScene) => void }) {
  const [name, setName] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return

    setSubmitting(true)
    setError(null)
    try {
      onCreated(await createHeyHueScene(trimmed))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create scene')
      setSubmitting(false)
    }
  }

  return (
    <form className="scene-edit-form" onSubmit={handleSubmit}>
      <label className="field">
        <span>Name</span>
        <input type="text" name="add-heyhue-scene-name" value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
      </label>

      {error && (
        <p role="alert" className="field">
          {error}
        </p>
      )}

      <div className="dialog-actions">
        <button type="button" onClick={onClose} disabled={submitting}>
          Cancel
        </button>
        <button type="submit" disabled={submitting || !name.trim()}>
          {submitting ? 'Creating…' : 'Create'}
        </button>
      </div>
    </form>
  )
}

const KNOWN_ARCHETYPES = ['sultan_bulb', 'spot_bulb', 'hue_lightstrip', 'plug', 'candle_bulb', 'unknown_archetype']

function describeSelector(selector: Selector): string {
  switch (selector.type) {
    case 'all':
      return 'all lights'
    case 'resourceType':
      return `resource type = ${selector.value}`
    case 'archetype':
      return `archetype = ${selector.value}`
    case 'capability':
      return `has ${selector.has}`
    case 'position':
      return `${selector.axis} ${selector.op} ${selector.value}`
    case 'function':
      return `function = ${selector.value}`
    case 'on':
      return `on = ${selector.value}`
    case 'name':
      return `name contains "${selector.contains}"`
    case 'distance':
      return `within ${selector.within} of (${selector.from.x}, ${selector.from.y}${selector.from.z !== undefined ? `, ${selector.from.z}` : ''})`
    case 'random':
      return `random ${Math.round(selector.fraction * 100)}% of (${describeSelector(selector.of)})`
    case 'all_of':
      return `ALL of (${selector.selectors.map(describeSelector).join(', ')})`
    case 'any_of':
      return `ANY of (${selector.selectors.map(describeSelector).join(', ')})`
    case 'not':
      return `NOT (${describeSelector(selector.selector)})`
    case 'nth':
      return `every ${selector.every}${selector.offset ? `, offset ${selector.offset}` : ''} of (${describeSelector(selector.of)})`
    case 'remaining':
      return 'remaining (not matched by an earlier rule)'
    case 'rotator': {
      const centerLabel =
        selector.center.type === 'fixed'
          ? `(${selector.center.x}, ${selector.center.y})`
          : selector.center.type === 'roomCenter'
            ? 'room center'
            : 'lamps centroid'
      return `rotator (${selector.direction === 'cw' ? 'CW' : 'CCW'}, ${selector.degreesPerSecond}°/s, center: ${centerLabel}${selector.equalizeSteps ? ', equal steps' : ''})`
    }
  }
}

function describeSelectorShort(selector: Selector): string {
  return selector.type === 'rotator' ? 'rotator' : describeSelector(selector)
}

function describeEffectShort(effect: Effect): string {
  switch (effect.type) {
    case 'flat':
      return 'flat color'
    case 'gradient':
      return 'gradient'
    case 'blink':
      return 'blink'
    case 'alternating':
      return 'alternating'
    case 'palette':
      return 'palette'
    case 'sparkle':
      return 'sparkle'
    case 'colorLoop':
      return 'color loop'
    case 'lightGradient':
      return 'gradient (static)'
    case 'gradientLoop':
      return 'gradient loop'
    case 'pulse':
      return 'pulse'
  }
}

function effectSwatchColors(effect: Effect): RgbColor[] {
  switch (effect.type) {
    case 'flat':
    case 'palette':
    case 'sparkle':
    case 'blink':
    case 'pulse':
      return effect.colors.map((c) => c.color)
    case 'colorLoop':
      return [...effect.startColors, ...effect.endColors].map((c) => c.color)
    case 'lightGradient':
    case 'gradientLoop':
      return effect.colors
    case 'alternating':
      return [effect.colorA, effect.colorB]
    case 'gradient':
      return effect.stops.map((s) => s.color)
  }
}

function previewSwatchColors(effect: Effect, elapsedMs: number): { color: RgbColor; brightness: number }[] {
  if (effect.type === 'lightGradient' || effect.type === 'gradientLoop') {
    const resource: SelectorResource = {
      id: 'preview',
      resourceType: 'light',
      name: 'preview',
      capabilities: new Set<SelectorCapability>(['gradient']),
      gradientPointsCapable: effect.colors.length,
    }
    const [action] = resolveEffect(effect, [resource], elapsedMs)
    return action?.gradientPoints?.map((p) => ({ color: p.color, brightness: action.brightness })) ?? []
  }
  const swatchCount = Math.max(effectSwatchColors(effect).length, 1)
  const resources: SelectorResource[] = Array.from({ length: swatchCount }, (_, i) => ({
    id: `preview-${i}`,
    resourceType: 'light',
    name: `preview-${String(i).padStart(2, '0')}`,
    capabilities: new Set<SelectorCapability>(),
  }))
  return resolveEffect(effect, resources, elapsedMs).map((action) => ({ color: action.color, brightness: action.brightness }))
}

const ROTATOR_PREVIEW_WALLS: SelectorResource[] = [0, 90, 180, 270].map((deg) => {
  const rad = (deg * Math.PI) / 180
  return {
    id: `wall-${deg}`,
    resourceType: 'light',
    name: `wall-${deg}`,
    capabilities: new Set<SelectorCapability>(),
    position: { x: 0.5 + 0.4 * Math.cos(rad), y: 0.5 + 0.4 * Math.sin(rad) },
  }
})

function rotatorPreviewCenter(selector: Extract<Selector, { type: 'rotator' }>): { x: number; y: number } {
  if (selector.center.type === 'fixed') return { x: selector.center.x, y: selector.center.y }
  if (selector.center.type === 'roomCenter') return { x: 0.5, y: 0.5 }
  return {
    x: ROTATOR_PREVIEW_WALLS.reduce((sum, w) => sum + w.position!.x!, 0) / ROTATOR_PREVIEW_WALLS.length,
    y: ROTATOR_PREVIEW_WALLS.reduce((sum, w) => sum + w.position!.y!, 0) / ROTATOR_PREVIEW_WALLS.length,
  }
}

interface RotatorPreviewResult {
  walls: { id: string; x: number; y: number; color: RgbColor | null; brightness: number }[]
  center: { x: number; y: number }
}

function previewRotatorHits(rule: SceneRule, elapsedMs: number, cursors: Map<string, number>): RotatorPreviewResult | null {
  if (rule.selector.type !== 'rotator') return null
  const caughtUp = rotatorCatchUpHits(rule.selector, ROTATOR_PREVIEW_WALLS, cursors.get(rule.id) ?? null, elapsedMs)
  const actionById = new Map<string, RgbColor & { brightness: number }>()
  if (caughtUp) {
    cursors.set(rule.id, caughtUp.segIndex)
    for (const hit of caughtUp.hits) {
      const wall = ROTATOR_PREVIEW_WALLS.find((w) => w.id === hit.id)
      if (!wall) continue
      const [action] = resolveEffect(rule.effect, [wall], elapsedMs - hit.turnStartElapsedMs)
      if (action) actionById.set(hit.id, { ...action.color, brightness: action.brightness })
    }
  }
  const walls = ROTATOR_PREVIEW_WALLS.map((wall) => {
    const action = actionById.get(wall.id)
    return { id: wall.id, x: wall.position!.x!, y: wall.position!.y!, color: action ?? null, brightness: action?.brightness ?? 0 }
  })
  return { walls, center: rotatorPreviewCenter(rule.selector) }
}

function effectTimingCaption(effect: Effect, tickIntervalMs: number): string | null {
  if (!('everyMs' in effect)) return null
  const everyMs = effect.everyMs ?? 500
  const ticksPerCycle = everyMs / tickIntervalMs
  const fadingNote = 'fading' in effect ? `, fading ${effect.fading ? 'on' : 'off (hard on/off by design, not a ramp)'}` : ''
  return `${everyMs}ms/cycle${fadingNote} -- ~${ticksPerCycle.toFixed(1)} ticks/cycle at this speed${
    ticksPerCycle < 4 ? ' (expect visible stepping)' : ''
  }`
}

function rotatorTimingCaption(selector: Extract<Selector, { type: 'rotator' }>, tickIntervalMs: number): string {
  const lapMs = (360 / Math.max(selector.degreesPerSecond, 0.001)) * 1000
  const slotMs = lapMs / ROTATOR_PREVIEW_WALLS.length
  const slotTicks = slotMs / tickIntervalMs
  return `${selector.direction}, ${selector.degreesPerSecond}°/s${selector.equalizeSteps ? ', equal steps' : ''} -- full lap ${(lapMs / 1000).toFixed(1)}s, ~${slotTicks.toFixed(1)} ticks per wall${
    slotTicks < 1 ? ' (shorter than one tick -- expect visible jumps)' : ''
  }`
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function describeModifier(modifier: Modifier, unitSystem: UnitSystem): string {
  switch (modifier.type) {
    case 'timeRange': {
      const range = `${pad2(modifier.startHour)}:${pad2(modifier.startMinute)}-${pad2(modifier.endHour)}:${pad2(modifier.endMinute)}`
      const days =
        modifier.days && modifier.days.length > 0 && modifier.days.length < 7
          ? ` on ${modifier.days.map((d) => WEEKDAY_LABELS[d]).join('/')}`
          : modifier.days && modifier.days.length >= 7
            ? ' every day'
            : ''
      return `only ${range}${days}`
    }
    case 'sensorThreshold': {
      const display =
        modifier.field === 'temperature'
          ? `${Math.round(celsiusToDisplayValue(modifier.value, unitSystem) * 10) / 10}${temperatureUnitLabel(unitSystem)}`
          : modifier.value
      return `only while ${modifier.field} ${modifier.op} ${display}`
    }
    case 'binaryState': {
      const stateLabel =
        modifier.field === 'motion'
          ? modifier.value
            ? 'motion detected'
            : 'no motion'
          : modifier.field === 'contact'
            ? modifier.value
              ? 'closed'
              : 'open'
            : modifier.value
              ? 'tampered'
              : 'not tampered'
      return `only while ${modifier.field} is ${stateLabel}`
    }
  }
}

type RuleGeneratorStep = 'selector' | 'modifiers' | 'effect'
const RULE_GENERATOR_STEPS: { id: RuleGeneratorStep; label: string }[] = [
  { id: 'selector', label: 'Selector' },
  { id: 'modifiers', label: 'Modifiers' },
  { id: 'effect', label: 'Effect' },
]

function ruleSnapshotKey(selector: Selector, modifiers: Modifier[], effect: Effect) {
  return JSON.stringify({ selector, modifiers, effect })
}

function HeyHueSceneEditForm({
  scene,
  rooms,
  zones,
  devices,
  lights,
  positions,
  source,
  onClose,
  onChanged,
  onRequestDelete,
}: {
  scene: HeyHueScene
  rooms: BridgeGroup[]
  zones: BridgeGroup[]
  devices: Device[]
  lights: BridgeLightRef[]
  positions: DevicePosition[]
  source: BridgeSource
  onClose: () => void
  onChanged: () => void
  onRequestDelete: () => void
}) {
  const [name, setName] = useState(scene.name)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const initialContent = useMemo(() => parseSceneContent(scene.content), [scene.content])
  const [rules, setRules] = useState<SceneRule[]>(initialContent.rules)
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null)
  const [savedRuleSnapshot, setSavedRuleSnapshot] = useState<string | null>(null)
  const [sceneSpeed, setSceneSpeed] = useState(initialContent.speed ?? 0.5)
  const [sceneAutoDynamic, setSceneAutoDynamic] = useState(initialContent.autoDynamic ?? false)
  const [sceneBrightness, setSceneBrightness] = useState(initialContent.brightness ?? 100)
  const [previewing, setPreviewing] = useState(false)
  const [previewElapsedMs, setPreviewElapsedMs] = useState(0)
  const [rotatorPreviewResults, setRotatorPreviewResults] = useState<Map<string, RotatorPreviewResult>>(new Map())
  const rotatorCursorsRef = useRef<Map<string, number>>(new Map())
  const previewElapsedRef = useRef(0)
  const rulesRef = useRef(rules)
  // oxlint-disable-next-line react/refs
  rulesRef.current = rules
  useEffect(() => {
    if (!previewing) {
      // oxlint-disable-next-line react/set-state-in-effect -- resetting the clock on deactivation is intentional here
      setPreviewElapsedMs(0)
      // oxlint-disable-next-line react/set-state-in-effect
      setRotatorPreviewResults(new Map())
      previewElapsedRef.current = 0
      rotatorCursorsRef.current = new Map()
      return
    }
    previewElapsedRef.current = 0
    rotatorCursorsRef.current = new Map()
    const intervalMs = speedToTickIntervalMs(sceneSpeed)
    const id = setInterval(() => {
      previewElapsedRef.current += intervalMs
      const elapsedMs = previewElapsedRef.current
      setPreviewElapsedMs(elapsedMs)
      const results = new Map<string, RotatorPreviewResult>()
      for (const rule of rulesRef.current) {
        const hit = previewRotatorHits(rule, elapsedMs, rotatorCursorsRef.current)
        if (hit) results.set(rule.id, hit)
      }
      setRotatorPreviewResults(results)
    }, intervalMs)
    return () => clearInterval(id)
  }, [previewing, sceneSpeed])
  const [streamingMode, setStreamingMode] = useState<'dtls' | 'rest' | undefined>(initialContent.streamingMode)
  const [savingRules, setSavingRules] = useState(false)
  const [rulesError, setRulesError] = useState<string | null>(null)

  const persistRules = async (nextRules: SceneRule[]) => {
    setSavingRules(true)
    setRulesError(null)
    try {
      await updateHeyHueScene(scene.id, {
        content: { rules: nextRules, speed: sceneSpeed, autoDynamic: sceneAutoDynamic, brightness: sceneBrightness, streamingMode },
      })
      setRules(nextRules)
      onChanged()
    } catch (err) {
      setRulesError(err instanceof Error ? err.message : 'Failed to save rule')
    } finally {
      setSavingRules(false)
    }
  }

  const [entertainmentServices, setEntertainmentServices] = useState<BridgeEntertainmentService[]>([])
  useEffect(() => {
    let cancelled = false
    void getBridgeEntertainmentServices(source)
      .then((services) => {
        if (!cancelled) setEntertainmentServices(services)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [source])

  const [heyHueRooms, setHeyHueRooms] = useState<Room[]>([])
  useEffect(() => {
    let cancelled = false
    void getCurrentBridgeId(source)
      .then((bridgeId) => listRooms(bridgeId))
      .then((rooms) => {
        if (!cancelled) setHeyHueRooms(rooms)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [source])

  const resolveRoomHeightM = (group: BridgeGroup): number => heyHueRooms.find((r) => r.bridgeRoomId === group.id)?.heightM ?? 2

  const [targetSelection, setTargetSelection] = useState<SceneTargetSelection>({ type: 'room', ids: [] })
  useEffect(() => {
    let cancelled = false
    void getActiveTargetsForHeyHueScene(scene.id).then((targets) => {
      if (cancelled || targets.length === 0) return
      const type = targets.some((t) => t.targetType === 'room') ? 'room' : 'zone'
      const ids = targets.filter((t) => t.targetType === type).map((t) => t.targetId)
      setTargetSelection({ type, ids })
    })
    return () => {
      cancelled = true
    }
  }, [scene.id])
  const workingGroups: { group: BridgeGroup; type: 'room' | 'zone' }[] = useMemo(() => {
    const source = targetSelection.type === 'zone' ? zones : rooms
    return targetSelection.ids
      .map((id) => source.find((g) => g.id === id))
      .filter((group): group is BridgeGroup => Boolean(group))
      .map((group) => ({ group, type: targetSelection.type }))
  }, [targetSelection, rooms, zones])

  const describeGroupFailures = (results: PromiseSettledResult<unknown>[], groups: { group: BridgeGroup }[]): string[] =>
    results
      .map((r, i) =>
        r.status === 'rejected'
          ? `${groups[i].group.metadata?.name ?? groups[i].group.id}: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`
          : null,
      )
      .filter((s): s is string => Boolean(s))

  const [ruleGenStep, setRuleGenStep] = useState<RuleGeneratorStep>('selector')
  const [testSelectorType, setTestSelectorType] = useState<Selector['type']>('all')
  const [testArchetype, setTestArchetype] = useState('')
  const [testCapability, setTestCapability] = useState<SelectorCapability>('color')
  const [testPositions, setTestPositions] = useState<{ axis: 'x' | 'y' | 'z'; op: '<' | '<=' | '>' | '>=' | '=='; value: string }[]>([
    { axis: 'x', op: '>', value: '0.5' },
  ])
  const [testFunction, setTestFunction] = useState<'functional' | 'decorative' | 'mixed'>('decorative')
  const [testNthEvery, setTestNthEvery] = useState('2')
  const [testNthOffset, setTestNthOffset] = useState('0')
  const [testOn, setTestOn] = useState(true)
  const [testNameContains, setTestNameContains] = useState('')
  const [testDistanceX, setTestDistanceX] = useState('0.5')
  const [testDistanceY, setTestDistanceY] = useState('0.5')
  const [testDistanceZ, setTestDistanceZ] = useState('')
  const [testDistanceWithin, setTestDistanceWithin] = useState('0.3')
  const [testRandomFraction, setTestRandomFraction] = useState('50')
  const [testRotatorDirection, setTestRotatorDirection] = useState<'cw' | 'ccw'>('cw')
  const [testRotatorDegreesPerSecond, setTestRotatorDegreesPerSecond] = useState('90')
  const [testRotatorCenterType, setTestRotatorCenterType] = useState<'lampsCentroid' | 'roomCenter' | 'fixed'>('lampsCentroid')
  const [testRotatorCenterX, setTestRotatorCenterX] = useState('0.5')
  const [testRotatorCenterY, setTestRotatorCenterY] = useState('0.5')
  const [testRotatorEqualize, setTestRotatorEqualize] = useState(false)

  const testSelector: Selector = useMemo(() => {
    switch (testSelectorType) {
      case 'archetype':
        return { type: 'archetype', value: testArchetype }
      case 'capability':
        return { type: 'capability', has: testCapability }
      case 'position': {
        const conditions = testPositions.map((p) => ({ type: 'position' as const, axis: p.axis, op: p.op, value: Number(p.value) || 0 }))
        return conditions.length === 1 ? conditions[0] : { type: 'all_of', selectors: conditions }
      }
      case 'function':
        return { type: 'function', value: testFunction }
      case 'nth':
        return { type: 'nth', of: { type: 'all' }, every: Math.max(1, Number(testNthEvery) || 1), offset: Number(testNthOffset) || 0 }
      case 'on':
        return { type: 'on', value: testOn }
      case 'name':
        return { type: 'name', contains: testNameContains }
      case 'distance':
        return {
          type: 'distance',
          from: {
            x: Number(testDistanceX) || 0,
            y: Number(testDistanceY) || 0,
            ...(testDistanceZ.trim() !== '' && { z: Number(testDistanceZ) || 0 }),
          },
          within: Number(testDistanceWithin) || 0,
        }
      case 'random':
        return { type: 'random', of: { type: 'all' }, fraction: Math.min(1, Math.max(0, (Number(testRandomFraction) || 0) / 100)) }
      case 'remaining':
        return { type: 'remaining' }
      case 'rotator':
        return {
          type: 'rotator',
          of: { type: 'all' },
          direction: testRotatorDirection,
          degreesPerSecond: Math.max(0, Number(testRotatorDegreesPerSecond) || 0),
          center:
            testRotatorCenterType === 'fixed'
              ? { type: 'fixed', x: Number(testRotatorCenterX) || 0, y: Number(testRotatorCenterY) || 0 }
              : { type: testRotatorCenterType },
          equalizeSteps: testRotatorEqualize,
        }
      default:
        return { type: 'all' }
    }
  }, [
    testSelectorType,
    testArchetype,
    testCapability,
    testPositions,
    testFunction,
    testNthEvery,
    testNthOffset,
    testOn,
    testNameContains,
    testDistanceX,
    testDistanceY,
    testDistanceZ,
    testDistanceWithin,
    testRandomFraction,
    testRotatorDirection,
    testRotatorDegreesPerSecond,
    testRotatorCenterType,
    testRotatorCenterX,
    testRotatorCenterY,
    testRotatorEqualize,
  ])

  const { matchedRuleDescriptionsByGroupId, ruleHasMatchAnywhere } = useMemo(() => {
    const byGroupId = new Map<string, Map<string, string>>()
    const matchedRuleIndices = new Set<number>()
    for (const { group } of workingGroups) {
      const roomHeightM = heyHueRooms.find((r) => r.bridgeRoomId === group.id)?.heightM ?? 2
      const context = buildRoomSelectorContext(group, devices, lights, positions, entertainmentServices, roomHeightM)
      const matchLists = resolveSelectorsInSequence(
        rules.map((r) => r.selector),
        context,
      )
      const byLightId = new Map<string, string>()
      rules.forEach((rule, i) => {
        const description = `${describeSelectorShort(rule.selector)} → ${describeEffectShort(rule.effect)}`
        for (const id of matchLists[i]) {
          if (context.find((r) => r.id === id)?.resourceType !== 'light') continue
          matchedRuleIndices.add(i)
          byLightId.set(id, byLightId.has(id) ? `${byLightId.get(id)}, ${description}` : description)
        }
      })
      byGroupId.set(group.id, byLightId)
    }
    return { matchedRuleDescriptionsByGroupId: byGroupId, ruleHasMatchAnywhere: rules.map((_, i) => matchedRuleIndices.has(i)) }
  }, [workingGroups, rules, devices, lights, positions, entertainmentServices, heyHueRooms])

  const [testEffectType, setTestEffectType] = useState<
    'none' | 'flat' | 'gradient' | 'palette' | 'sparkle' | 'colorLoop' | 'lightGradient' | 'gradientLoop' | 'pulse'
  >('none')
  const [testFlatColors, setTestFlatColors] = useState<ColorStop[]>([{ color: { r: 255, g: 200, b: 120 }, brightness: 100 }])
  const [testGradientAxis, setTestGradientAxis] = useState<'x' | 'y' | 'z'>('y')
  const [testGradientStops, setTestGradientStops] = useState<{ at: number; color: RgbColor }[]>([
    { at: 0, color: { r: 20, g: 20, b: 20 } },
    { at: 1, color: { r: 255, g: 210, b: 60 } },
  ])
  const [testPaletteColors, setTestPaletteColors] = useState<ColorStop[]>([
    { color: { r: 255, g: 0, b: 0 }, brightness: 100 },
    { color: { r: 0, g: 200, b: 0 }, brightness: 100 },
    { color: { r: 0, g: 100, b: 255 }, brightness: 100 },
  ])

  const [testColorLoopStartColors, setTestColorLoopStartColors] = useState<ColorStop[]>([{ color: { r: 255, g: 0, b: 0 }, brightness: 100 }])
  const [testColorLoopEndColors, setTestColorLoopEndColors] = useState<ColorStop[]>([{ color: { r: 0, g: 0, b: 255 }, brightness: 100 }])
  const [testColorLoopEveryMs, setTestColorLoopEveryMs] = useState('2000')
  const [testSparkleEveryMs, setTestSparkleEveryMs] = useState('500')
  const [testColorLoopFading, setTestColorLoopFading] = useState(true)
  const [testColorLoopBounce, setTestColorLoopBounce] = useState(true)
  const [colorLoopEditingEnd, setColorLoopEditingEnd] = useState(false)

  const [testGradientLoopColors, setTestGradientLoopColors] = useState<RgbColor[]>([
    { r: 255, g: 0, b: 128 },
    { r: 180, g: 0, b: 255 },
    { r: 0, g: 180, b: 255 },
  ])
  const [testGradientLoopStyle, setTestGradientLoopStyle] = useState<GradientStyle>('linear')
  const [testGradientLoopReversed, setTestGradientLoopReversed] = useState(false)
  const [testGradientLoopEveryMs, setTestGradientLoopEveryMs] = useState('2000')
  const [testGradientLoopBounce, setTestGradientLoopBounce] = useState(false)

  const [testPulseColors, setTestPulseColors] = useState<ColorStop[]>([{ color: { r: 255, g: 180, b: 60 }, brightness: 100 }])
  const [testPulseEveryMs, setTestPulseEveryMs] = useState('1000')
  const [testPulseFading, setTestPulseFading] = useState(true)
  const addPulseColor = () => setTestPulseColors((prev) => [...prev, { color: { r: 255, g: 255, b: 255 }, brightness: 100 }])
  const removePulseColor = (index: number) => setTestPulseColors((prev) => prev.filter((_, i) => i !== index))
  const updatePulseColor = (index: number, patch: Partial<ColorStop>) =>
    setTestPulseColors((prev) => prev.map((c, i) => (i === index ? { ...c, ...patch } : c)))

  const addGradientStop = () => setTestGradientStops((prev) => [...prev, { at: 0.5, color: { r: 255, g: 255, b: 255 } }])
  const removeGradientStop = (index: number) => setTestGradientStops((prev) => prev.filter((_, i) => i !== index))
  const updateGradientStop = (index: number, patch: Partial<{ at: number; color: RgbColor }>) =>
    setTestGradientStops((prev) => prev.map((s, i) => (i === index ? { ...s, ...patch } : s)))

  const addPaletteColor = () => setTestPaletteColors((prev) => [...prev, { color: { r: 255, g: 255, b: 255 }, brightness: 100 }])
  const removePaletteColor = (index: number) => setTestPaletteColors((prev) => prev.filter((_, i) => i !== index))
  const updatePaletteColor = (index: number, patch: Partial<ColorStop>) =>
    setTestPaletteColors((prev) => prev.map((c, i) => (i === index ? { ...c, ...patch } : c)))

  const addFlatColor = () => setTestFlatColors((prev) => [...prev, { color: { r: 255, g: 255, b: 255 }, brightness: 100 }])
  const removeFlatColor = (index: number) => setTestFlatColors((prev) => prev.filter((_, i) => i !== index))
  const updateFlatColor = (index: number, patch: Partial<ColorStop>) =>
    setTestFlatColors((prev) => prev.map((c, i) => (i === index ? { ...c, ...patch } : c)))

  const addPositionCondition = () => setTestPositions((prev) => [...prev, { axis: 'x', op: '>', value: '0.5' }])
  const removePositionCondition = (index: number) => setTestPositions((prev) => prev.filter((_, i) => i !== index))
  const updatePositionCondition = (index: number, patch: Partial<(typeof testPositions)[number]>) =>
    setTestPositions((prev) => prev.map((p, i) => (i === index ? { ...p, ...patch } : p)))

  const addColorLoopColor = () => {
    const blank = { color: { r: 255, g: 255, b: 255 }, brightness: 100 }
    setTestColorLoopStartColors((prev) => [...prev, blank])
    setTestColorLoopEndColors((prev) => [...prev, blank])
  }
  const removeColorLoopColor = (index: number) => {
    setTestColorLoopStartColors((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : prev))
    setTestColorLoopEndColors((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : prev))
  }
  const updateColorLoopStartColor = (index: number, patch: Partial<ColorStop>) =>
    setTestColorLoopStartColors((prev) => prev.map((c, i) => (i === index ? { ...c, ...patch } : c)))
  const updateColorLoopEndColor = (index: number, patch: Partial<ColorStop>) =>
    setTestColorLoopEndColors((prev) => prev.map((c, i) => (i === index ? { ...c, ...patch } : c)))

  const changeTestGradientLoopStyle = (style: GradientStyle) => {
    setTestGradientLoopStyle(style)
    const { minColors, maxColors } = GRADIENT_STYLES[style]
    setTestGradientLoopColors((prev) => {
      if (prev.length > maxColors) return prev.slice(0, maxColors)
      if (prev.length < minColors) {
        const last = prev[prev.length - 1] ?? { r: 255, g: 255, b: 255 }
        return [...prev, ...Array.from({ length: minColors - prev.length }, () => last)]
      }
      return prev
    })
  }

  const [testModifiers, setTestModifiers] = useState<Modifier[]>([])
  const [testModifierDraftType, setTestModifierDraftType] = useState<'' | Modifier['type']>('')
  const [testEditingModifierIndex, setTestEditingModifierIndex] = useState<number | null>(null)
  const [testModTimeStart, setTestModTimeStart] = useState('22:00')
  const [testModTimeEnd, setTestModTimeEnd] = useState('06:00')
  const [testModTimePickerOpen, setTestModTimePickerOpen] = useState<'start' | 'end' | null>(null)
  const [timeFormat, setTimeFormat] = useState<Settings['timeFormat']>('24h')
  const [unitSystem] = useState(loadUnitSystem)
  useEffect(() => {
    let cancelled = false
    void getSettings()
      .then((settings) => {
        if (!cancelled) setTimeFormat(settings.timeFormat)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])
  const [testModTimeDays, setTestModTimeDays] = useState<number[]>([])
  const [testModSensorField, setTestModSensorField] = useState<'temperature' | 'light_level'>('temperature')
  const [testModSensorOp, setTestModSensorOp] = useState<'<' | '<=' | '>' | '>=' | '=='>('>')
  const [testModSensorValue, setTestModSensorValue] = useState('20')
  const [testModBinaryField, setTestModBinaryField] = useState<'motion' | 'contact' | 'tamper'>('motion')
  const [testModBinaryValue, setTestModBinaryValue] = useState(true)

  const buildModifierSensorSelector = (field: string): Selector => ({ type: 'resourceType', value: field })

  const resetModifierDraftFields = () => {
    setTestModifierDraftType('')
    setTestEditingModifierIndex(null)
    setTestModTimeStart('22:00')
    setTestModTimeEnd('06:00')
    setTestModTimeDays([])
    setTestModSensorField('temperature')
    setTestModSensorOp('>')
    setTestModSensorValue('20')
    setTestModBinaryField('motion')
    setTestModBinaryValue(true)
  }

  const commitModifierDraft = () => {
    let draft: Modifier | null = null
    if (testModifierDraftType === 'timeRange') {
      const [startHour, startMinute] = testModTimeStart.split(':').map(Number)
      const [endHour, endMinute] = testModTimeEnd.split(':').map(Number)
      draft = {
        type: 'timeRange',
        startHour: startHour || 0,
        startMinute: startMinute || 0,
        endHour: endHour || 0,
        endMinute: endMinute || 0,
        days: testModTimeDays.length > 0 ? testModTimeDays : undefined,
      }
    } else if (testModifierDraftType === 'sensorThreshold') {
      draft = {
        type: 'sensorThreshold',
        selector: buildModifierSensorSelector(testModSensorField),
        field: testModSensorField,
        op: testModSensorOp,
        value: Number(testModSensorValue) || 0,
      }
    } else if (testModifierDraftType === 'binaryState') {
      draft = {
        type: 'binaryState',
        selector: buildModifierSensorSelector(testModBinaryField),
        field: testModBinaryField,
        value: testModBinaryValue,
      }
    }
    if (!draft) return
    const finalDraft = draft
    setTestModifiers((prev) =>
      testEditingModifierIndex !== null ? prev.map((m, i) => (i === testEditingModifierIndex ? finalDraft : m)) : [...prev, finalDraft],
    )
    resetModifierDraftFields()
  }

  const removeModifier = (index: number) => {
    setTestModifiers((prev) => prev.filter((_, i) => i !== index))
    if (testEditingModifierIndex === index) resetModifierDraftFields()
  }

  const loadModifierDraft = (modifier: Modifier, index: number) => {
    setTestEditingModifierIndex(index)
    setTestModifierDraftType(modifier.type)
    if (modifier.type === 'timeRange') {
      setTestModTimeStart(`${pad2(modifier.startHour)}:${pad2(modifier.startMinute)}`)
      setTestModTimeEnd(`${pad2(modifier.endHour)}:${pad2(modifier.endMinute)}`)
      setTestModTimeDays(modifier.days ?? [])
    } else if (modifier.type === 'sensorThreshold') {
      setTestModSensorField(modifier.field)
      setTestModSensorOp(modifier.op)
      setTestModSensorValue(String(modifier.value))
    } else if (modifier.type === 'binaryState') {
      setTestModBinaryField(modifier.field)
      setTestModBinaryValue(modifier.value)
    }
  }

  const loadModifiersIntoForm = (modifiers: Modifier[] | undefined) => {
    setTestModifiers(modifiers ?? [])
    resetModifierDraftFields()
  }

  const testEffect: Effect | null = useMemo(() => {
    if (testEffectType === 'flat') return { type: 'flat', colors: testFlatColors }
    if (testEffectType === 'gradient') return { type: 'gradient', axis: testGradientAxis, stops: testGradientStops }
    if (testEffectType === 'palette') return { type: 'palette', colors: testPaletteColors }
    if (testEffectType === 'sparkle')
      return { type: 'sparkle', colors: testPaletteColors, everyMs: Math.max(50, Number(testSparkleEveryMs) || 500) }
    if (testEffectType === 'colorLoop')
      return {
        type: 'colorLoop',
        startColors: testColorLoopStartColors,
        endColors: testColorLoopEndColors,
        everyMs: Math.max(50, Number(testColorLoopEveryMs) || 2000),
        fading: testColorLoopFading,
        bounce: testColorLoopBounce,
      }
    if (testEffectType === 'lightGradient')
      return { type: 'lightGradient', colors: testGradientLoopColors, style: testGradientLoopStyle, reversed: testGradientLoopReversed }
    if (testEffectType === 'gradientLoop')
      return {
        type: 'gradientLoop',
        colors: testGradientLoopColors,
        style: testGradientLoopStyle,
        reversed: testGradientLoopReversed,
        everyMs: Math.max(50, Number(testGradientLoopEveryMs) || 2000),
        bounce: testGradientLoopBounce,
      }
    if (testEffectType === 'pulse')
      return { type: 'pulse', colors: testPulseColors, everyMs: Math.max(50, Number(testPulseEveryMs) || 1000), fading: testPulseFading }
    return null
  }, [
    testEffectType,
    testFlatColors,
    testGradientAxis,
    testGradientStops,
    testPaletteColors,
    testSparkleEveryMs,
    testColorLoopStartColors,
    testColorLoopEndColors,
    testColorLoopEveryMs,
    testColorLoopFading,
    testColorLoopBounce,
    testGradientLoopColors,
    testGradientLoopStyle,
    testGradientLoopReversed,
    testGradientLoopEveryMs,
    testGradientLoopBounce,
    testPulseColors,
    testPulseEveryMs,
    testPulseFading,
  ])

  const showDynamicControls =
    (testEffect ? isDynamicEffect(testEffect) : false) ||
    testModifiers.length > 0 ||
    testSelector.type === 'rotator' ||
    rules.some((r) => isDynamicEffect(r.effect) || (r.modifiers && r.modifiers.length > 0) || r.selector.type === 'rotator')

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- turning off a now-meaningless preview is intentional here
    if (!showDynamicControls && previewing) setPreviewing(false)
  }, [showDynamicControls, previewing])

  const ruleUnchangedSinceSave = editingRuleId !== null && testEffect !== null && ruleSnapshotKey(testSelector, testModifiers, testEffect) === savedRuleSnapshot
  const createRuleDisabled = savingRules || !testEffect || ruleUnchangedSinceSave
  const createRuleTooltip = !testEffect
    ? 'Pick a selector and an effect first -- the selector and/or the effect are still missing.'
    : ruleUnchangedSinceSave
      ? 'No rule settings have changed since this rule was last saved.'
      : undefined

  const loadSelectorIntoForm = (selector: Selector) => {
    const isPositionSelector = (s: Selector): s is Extract<Selector, { type: 'position' }> => s.type === 'position'
    if (selector.type === 'all_of' && selector.selectors.length > 0 && selector.selectors.every(isPositionSelector)) {
      setTestSelectorType('position')
      setTestPositions(selector.selectors.filter(isPositionSelector).map((s) => ({ axis: s.axis, op: s.op, value: String(s.value) })))
      return
    }
    setTestSelectorType(selector.type)
    switch (selector.type) {
      case 'archetype':
        setTestArchetype(selector.value)
        break
      case 'capability':
        setTestCapability(selector.has)
        break
      case 'position':
        setTestPositions([{ axis: selector.axis, op: selector.op, value: String(selector.value) }])
        break
      case 'function':
        setTestFunction(selector.value)
        break
      case 'nth':
        setTestNthEvery(String(selector.every))
        setTestNthOffset(String(selector.offset ?? 0))
        break
      case 'on':
        setTestOn(selector.value)
        break
      case 'name':
        setTestNameContains(selector.contains)
        break
      case 'distance':
        setTestDistanceX(String(selector.from.x))
        setTestDistanceY(String(selector.from.y))
        setTestDistanceZ(selector.from.z !== undefined ? String(selector.from.z) : '')
        setTestDistanceWithin(String(selector.within))
        break
      case 'random':
        setTestRandomFraction(String(Math.round(selector.fraction * 100)))
        break
      case 'rotator':
        setTestRotatorDirection(selector.direction)
        setTestRotatorDegreesPerSecond(String(selector.degreesPerSecond))
        setTestRotatorCenterType(selector.center.type)
        setTestRotatorEqualize(Boolean(selector.equalizeSteps))
        if (selector.center.type === 'fixed') {
          setTestRotatorCenterX(String(selector.center.x))
          setTestRotatorCenterY(String(selector.center.y))
        }
        break
      default:
        break
    }
  }

  const loadEffectIntoForm = (effect: Effect) => {
    switch (effect.type) {
      case 'flat':
        setTestEffectType('flat')
        setTestFlatColors(effect.colors)
        break
      case 'gradient':
        setTestEffectType('gradient')
        setTestGradientAxis(effect.axis)
        setTestGradientStops(effect.stops)
        break
      case 'palette':
        setTestEffectType('palette')
        setTestPaletteColors(effect.colors)
        break
      case 'sparkle':
        setTestEffectType('sparkle')
        setTestPaletteColors(effect.colors)
        setTestSparkleEveryMs(String(effect.everyMs ?? 500))
        break
      case 'colorLoop':
        setTestEffectType('colorLoop')
        setTestColorLoopStartColors(effect.startColors)
        setTestColorLoopEndColors(effect.endColors)
        setTestColorLoopEveryMs(String(effect.everyMs))
        setTestColorLoopFading(effect.fading)
        setTestColorLoopBounce(effect.bounce ?? false)
        break
      case 'lightGradient':
        setTestEffectType('lightGradient')
        setTestGradientLoopColors(effect.colors)
        setTestGradientLoopStyle(effect.style)
        setTestGradientLoopReversed(effect.reversed ?? false)
        break
      case 'gradientLoop':
        setTestEffectType('gradientLoop')
        setTestGradientLoopColors(effect.colors)
        setTestGradientLoopStyle(effect.style)
        setTestGradientLoopReversed(effect.reversed ?? false)
        setTestGradientLoopEveryMs(String(effect.everyMs))
        setTestGradientLoopBounce(effect.bounce ?? false)
        break
      case 'pulse':
        setTestEffectType('pulse')
        setTestPulseColors(effect.colors)
        setTestPulseEveryMs(String(effect.everyMs))
        setTestPulseFading(effect.fading)
        break
      default:
        setTestEffectType('none')
        break
    }
  }

  const handleEditRule = (rule: SceneRule) => {
    loadSelectorIntoForm(rule.selector)
    loadModifiersIntoForm(rule.modifiers)
    loadEffectIntoForm(rule.effect)
    setEditingRuleId(rule.id)
    setSavedRuleSnapshot(ruleSnapshotKey(rule.selector, rule.modifiers ?? [], rule.effect))
  }

  const handleCancelEditRule = () => {
    setEditingRuleId(null)
    setSavedRuleSnapshot(null)
    setTestSelectorType('all')
    setTestModifiers([])
    resetModifierDraftFields()
    setTestEffectType('none')
  }

  const handleAddRule = () => {
    if (!testEffect) return
    if (editingRuleId) {
      void persistRules(
        rules.map((r) => (r.id === editingRuleId ? { id: editingRuleId, selector: testSelector, modifiers: testModifiers, effect: testEffect } : r)),
      )
      setSavedRuleSnapshot(ruleSnapshotKey(testSelector, testModifiers, testEffect))
      return
    }
    const newRuleId = crypto.randomUUID()
    void persistRules([...rules, { id: newRuleId, selector: testSelector, modifiers: testModifiers, effect: testEffect }])
    setEditingRuleId(newRuleId)
    setSavedRuleSnapshot(ruleSnapshotKey(testSelector, testModifiers, testEffect))
  }
  const handleRemoveRule = (ruleId: string) => {
    if (editingRuleId === ruleId) handleCancelEditRule()
    void persistRules(rules.filter((r) => r.id !== ruleId))
  }

  const releaseGroup = (group: BridgeGroup, type: 'room' | 'zone') =>
    releaseLightsForChange(source, resolveGroupLightIds({ id: group.id, rtype: type }, rooms, zones, devices), { targetId: group.id })

  const applySceneToGroup = async (group: BridgeGroup, type: 'room' | 'zone') => {
    await releaseGroup(group, type)
    await applyNativeSceneOnce({
      source,
      sceneId: scene.id,
      rules,
      sceneBrightness,
      group,
      devices,
      lights,
      positions,
      entertainmentServices,
      roomHeightM: resolveRoomHeightM(group),
    })
    await recordOneShotHeyHueScene(scene.id, group.id).catch((err: unknown) => console.warn('[scenes] one-shot record failed', err))
  }

  const [applying, setApplying] = useState(false)
  const [applyError, setApplyError] = useState<string | null>(null)

  const handleApply = async () => {
    if (workingGroups.length === 0) return
    setApplying(true)
    setApplyError(null)
    try {
      const results = await Promise.allSettled(workingGroups.map(({ group, type }) => applySceneToGroup(group, type)))
      const failures = describeGroupFailures(results, workingGroups)
      if (failures.length > 0) setApplyError(`Failed for: ${failures.join('; ')}`)
      if (failures.length < workingGroups.length) {
        const releasedGroupIds = new Set(workingGroups.filter((_, i) => results[i].status === 'fulfilled').map(({ group }) => group.id))
        if (sceneAutoDynamic) await handleActivate({ releasedGroupIds })
      }
    } catch (err) {
      setApplyError(err instanceof Error ? err.message : 'Failed to apply')
    } finally {
      setApplying(false)
    }
  }

  const [activeTargetIds, setActiveTargetIds] = useState<Set<string>>(new Set())
  const [activating, setActivating] = useState(false)
  const [activateError, setActivateError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void Promise.all(
      workingGroups.map(({ group }) => isHeyHueSceneActive(scene.id, group.id).then((active) => ({ id: group.id, active }))),
    ).then((results) => {
      if (!cancelled) setActiveTargetIds(new Set(results.filter((r) => r.active).map((r) => r.id)))
    })
    return () => {
      cancelled = true
    }
  }, [scene.id, workingGroups])

  const activeTargetCount = workingGroups.filter(({ group }) => activeTargetIds.has(group.id)).length

  const handleActivate = async ({ releasedGroupIds }: { releasedGroupIds?: Set<string> } = {}) => {
    if (workingGroups.length === 0) return
    setActivating(true)
    setActivateError(null)
    try {
      const bridgeId = await getCurrentBridgeId(source)
      if (!bridgeId) throw new Error('No bridge connected')
      const results = await Promise.allSettled(
        workingGroups.map(async ({ group, type }) => {
          if (!releasedGroupIds?.has(group.id)) await releaseGroup(group, type)
          return activateHeyHueScene(scene.id, group.id, bridgeId, type)
        }),
      )
      const succeededIds = workingGroups.filter((_, i) => results[i].status === 'fulfilled').map(({ group }) => group.id)
      setActiveTargetIds((prev) => new Set([...prev, ...succeededIds]))
      const failures = describeGroupFailures(results, workingGroups)
      if (failures.length > 0) setActivateError(`Failed for: ${failures.join('; ')}`)
    } catch (err) {
      setActivateError(err instanceof Error ? err.message : 'Failed to start')
    } finally {
      setActivating(false)
    }
  }

  const handleDeactivate = async () => {
    if (workingGroups.length === 0) return
    setActivating(true)
    setActivateError(null)
    try {
      const results = await Promise.allSettled(workingGroups.map(({ group }) => deactivateHeyHueScene(scene.id, group.id)))
      const succeededIds = new Set(workingGroups.filter((_, i) => results[i].status === 'fulfilled').map(({ group }) => group.id))
      setActiveTargetIds((prev) => new Set([...prev].filter((id) => !succeededIds.has(id))))
      const failures = describeGroupFailures(results, workingGroups)
      if (failures.length > 0) setActivateError(`Failed for: ${failures.join('; ')}`)
    } catch (err) {
      setActivateError(err instanceof Error ? err.message : 'Failed to stop')
    } finally {
      setActivating(false)
    }
  }

  const [overrideExistsByGroupId, setOverrideExistsByGroupId] = useState<Record<string, boolean>>({})
  const [savingOverride, setSavingOverride] = useState(false)
  const [overrideError, setOverrideError] = useState<string | null>(null)
  const [overrideSaved, setOverrideSaved] = useState(false)
  const [overrideModeDismissed, setOverrideModeDismissed] = useState(false)

  useEffect(() => {
    let cancelled = false
    void Promise.all(
      workingGroups.map(({ group }) =>
        getSceneOverride(scene.id, group.id).then((overrides) => ({ id: group.id, exists: Object.keys(overrides).length > 0 })),
      ),
    ).then((results) => {
      if (cancelled) return
      setOverrideExistsByGroupId(Object.fromEntries(results.map((r) => [r.id, r.exists])))
      if (results.some((r) => r.exists)) setOverrideModeDismissed(false)
    })
    return () => {
      cancelled = true
    }
  }, [scene.id, workingGroups])

  const overrideSetCount = workingGroups.filter(({ group }) => overrideExistsByGroupId[group.id]).length
  const inOverrideMode = overrideSetCount > 0 && !overrideModeDismissed

  const handleSaveOverride = async () => {
    if (workingGroups.length === 0) return
    setSavingOverride(true)
    setOverrideError(null)
    setOverrideSaved(false)
    try {
      const results = await Promise.allSettled(
        workingGroups.map(async ({ group }) => {
          const context = buildRoomSelectorContext(group, devices, lights, positions, entertainmentServices, resolveRoomHeightM(group))
          const baseline = resolveSceneRules(rules, context)
          const overrides: Record<string, { color: RgbColor; brightness: number }> = {}
          for (const action of baseline) {
            const light = lights.find((l) => l.id === action.id)
            const rgb = light?.color ? xyToRgb(light.color.xy.x, light.color.xy.y) : [action.color.r, action.color.g, action.color.b]
            overrides[action.id] = { color: { r: rgb[0], g: rgb[1], b: rgb[2] }, brightness: light?.dimming?.brightness ?? action.brightness }
          }
          await setSceneOverride(scene.id, group.id, overrides)
          return { id: group.id, exists: Object.keys(overrides).length > 0 }
        }),
      )
      const succeeded = results.filter((r): r is PromiseFulfilledResult<{ id: string; exists: boolean }> => r.status === 'fulfilled')
      setOverrideExistsByGroupId((prev) => ({ ...prev, ...Object.fromEntries(succeeded.map((r) => [r.value.id, r.value.exists])) }))
      const failures = describeGroupFailures(results, workingGroups)
      if (failures.length > 0) setOverrideError(`Failed for: ${failures.join('; ')}`)
      else {
        setOverrideSaved(true)
        setOverrideModeDismissed(false)
      }
    } catch (err) {
      setOverrideError(err instanceof Error ? err.message : 'Failed to save override')
    } finally {
      setSavingOverride(false)
    }
  }

  const handleClearOverride = async (groupId: string) => {
    setSavingOverride(true)
    setOverrideError(null)
    try {
      await deleteSceneOverride(scene.id, groupId)
      setOverrideExistsByGroupId((prev) => ({ ...prev, [groupId]: false }))
      setOverrideSaved(false)
    } catch (err) {
      setOverrideError(err instanceof Error ? err.message : 'Failed to clear override')
    } finally {
      setSavingOverride(false)
    }
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return

    setSubmitting(true)
    setError(null)
    try {
      await updateHeyHueScene(scene.id, {
        name: trimmed,
        content: { rules, speed: sceneSpeed, autoDynamic: sceneAutoDynamic, brightness: sceneBrightness, streamingMode },
      })
      onChanged()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save')
      setSubmitting(false)
    }
  }

  return (
    <form className="scene-edit-form" onSubmit={handleSubmit}>
      <label className="field">
        <span>Name</span>
        <input type="text" name="edit-heyhue-scene-name" value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
      </label>

      <div className="scene-edit-form-steps">
      <div className="scene-edit-form-step-col">
      <fieldset className={`field${inOverrideMode ? ' scene-edit-override-active' : ''}`}>
        <legend>Rule generator</legend>

        <div className="tile-button-row">
          {RULE_GENERATOR_STEPS.map((step) => (
            <button
              key={step.id}
              type="button"
              className={`tile-button${step.id === ruleGenStep ? ' active' : ''}`}
              data-help-key={`rule-generator-step-${step.id}`}
              onClick={() => setRuleGenStep(step.id)}
            >
              {step.label}
            </button>
          ))}
          {rules.length > 0 && (ruleUnchangedSinceSave || (editingRuleId === null && !testEffect)) && (
            <button
              type="button"
              className="icon-button scene-rule-add-another"
              aria-label="Add another rule"
              name="heyhue-scene-add-another-rule"
              onClick={handleCancelEditRule}
            >
              +
            </button>
          )}
        </div>

        {ruleGenStep === 'selector' && (
          <>
        <label className="field">
          <span>Selector</span>
          <select
            name="heyhue-scene-test-selector-type"
            value={testSelectorType}
            onChange={(e) => setTestSelectorType(e.target.value as Selector['type'])}
          >
            <option value="all">All</option>
            <option value="archetype">Archetype</option>
            <option value="capability">Capability</option>
            <option value="position">Position</option>
            <option value="function">Function</option>
            <option value="nth">Every Nth light</option>
            <option value="on">On/off</option>
            <option value="name">Name contains</option>
            <option value="random">Random subset</option>
            <option value="remaining">Remaining (not matched by an earlier rule)</option>
            <option value="rotator">Rotator (sweeping "clock hand")</option>
          </select>
        </label>
        {testSelectorType === 'remaining' && (
          <p className="field-hint">
            Matches whatever none of this scene's OTHER already-saved rules matched -- lets a later rule say "everything
            else" without needing to know what an earlier rule (e.g. a gradient-only one) already covered. Only means
            anything once there's at least one other saved rule above.
          </p>
        )}

        {testSelectorType === 'archetype' && (
          <label className="field">
            <span>Archetype</span>
            <input
              type="text"
              name="heyhue-scene-test-archetype"
              list="heyhue-known-archetypes"
              value={testArchetype}
              onChange={(e) => setTestArchetype(e.target.value)}
              placeholder="e.g. spot_bulb"
            />
            <datalist id="heyhue-known-archetypes">
              {KNOWN_ARCHETYPES.map((archetype) => (
                <option key={archetype} value={archetype} />
              ))}
            </datalist>
          </label>
        )}

        {testSelectorType === 'capability' && (
          <label className="field">
            <span>Has capability</span>
            <select name="heyhue-scene-test-capability" value={testCapability} onChange={(e) => setTestCapability(e.target.value as SelectorCapability)}>
              <option value="color">color</option>
              <option value="colorTemperature">colorTemperature</option>
              <option value="dimming">dimming</option>
              <option value="gradient">gradient</option>
              <option value="entertainment">entertainment (DTLS-capable)</option>
            </select>
          </label>
        )}

        {testSelectorType === 'position' && (
          <label className="field">
            <span>Position</span>
            {testPositions.map((p, i) => (
              <div key={i} className="tile-button-row">
                <select
                  name={`heyhue-scene-test-axis-${i}`}
                  value={p.axis}
                  onChange={(e) => updatePositionCondition(i, { axis: e.target.value as 'x' | 'y' | 'z' })}
                >
                  <option value="x">x</option>
                  <option value="y">y</option>
                  <option value="z">z</option>
                </select>
                <select
                  name={`heyhue-scene-test-op-${i}`}
                  value={p.op}
                  onChange={(e) => updatePositionCondition(i, { op: e.target.value as (typeof testPositions)[number]['op'] })}
                >
                  <option value="<">&lt;</option>
                  <option value="<=">&lt;=</option>
                  <option value=">">&gt;</option>
                  <option value=">=">&gt;=</option>
                  <option value="==">==</option>
                </select>
                <input
                  type="number"
                  name={`heyhue-scene-test-value-${i}`}
                  step={0.1}
                  value={p.value}
                  onChange={(e) => updatePositionCondition(i, { value: e.target.value })}
                />
                {testPositions.length > 1 && (
                  <button type="button" className="icon-button" aria-label="Remove this condition" title="Remove this condition" onClick={() => removePositionCondition(i)}>
                    ✕
                  </button>
                )}
              </div>
            ))}
            <button type="button" className="link-button" onClick={addPositionCondition}>
              + Add condition
            </button>
            {testPositions.length > 1 && (
              <p className="field-hint">
                Every condition above must match (AND) -- e.g. z &gt; 0.333 AND z &lt;= 0.666 selects the middle third of the room's height.
              </p>
            )}
          </label>
        )}

        {testSelectorType === 'function' && (
          <label className="field">
            <span>Function</span>
            <select name="heyhue-scene-test-function" value={testFunction} onChange={(e) => setTestFunction(e.target.value as typeof testFunction)}>
              <option value="functional">functional (for tasks)</option>
              <option value="decorative">decorative</option>
              <option value="mixed">mixed</option>
            </select>
          </label>
        )}

        {testSelectorType === 'nth' && (
          <label className="field">
            <span>Every Nth of all lights</span>
            <div className="tile-button-row">
              <input
                type="number"
                name="heyhue-scene-test-nth-every"
                min={1}
                value={testNthEvery}
                onChange={(e) => setTestNthEvery(e.target.value)}
              />
              <span className="field-hint">starting at offset</span>
              <input
                type="number"
                name="heyhue-scene-test-nth-offset"
                min={0}
                value={testNthOffset}
                onChange={(e) => setTestNthOffset(e.target.value)}
              />
            </div>
            <p className="field-hint">
              Only wraps "all lights" for now, not a nested selector of your own choosing -- pair with other rules by adding
              several, one per offset, to split a room's lights evenly.
            </p>
          </label>
        )}

        {testSelectorType === 'on' && (
          <label className="field">
            <span>Currently</span>
            <select name="heyhue-scene-test-on" value={testOn ? 'on' : 'off'} onChange={(e) => setTestOn(e.target.value === 'on')}>
              <option value="on">On</option>
              <option value="off">Off</option>
            </select>
          </label>
        )}

        {testSelectorType === 'name' && (
          <label className="field">
            <span>Name contains</span>
            <input
              type="text"
              name="heyhue-scene-test-name"
              value={testNameContains}
              onChange={(e) => setTestNameContains(e.target.value)}
              placeholder="e.g. lamp"
            />
          </label>
        )}

        {testSelectorType === 'distance' && (
          <label className="field">
            <span>Distance</span>
            <div className="tile-button-row">
              <input type="number" name="heyhue-scene-test-distance-x" step={0.1} value={testDistanceX} onChange={(e) => setTestDistanceX(e.target.value)} />
              <input type="number" name="heyhue-scene-test-distance-y" step={0.1} value={testDistanceY} onChange={(e) => setTestDistanceY(e.target.value)} />
              <input
                type="number"
                name="heyhue-scene-test-distance-z"
                step={0.1}
                placeholder="z (optional)"
                value={testDistanceZ}
                onChange={(e) => setTestDistanceZ(e.target.value)}
              />
              <span className="field-hint">within</span>
              <input
                type="number"
                name="heyhue-scene-test-distance-within"
                step={0.05}
                value={testDistanceWithin}
                onChange={(e) => setTestDistanceWithin(e.target.value)}
              />
            </div>
            <p className="field-hint">x, y, z (all 0-1 fractions of the room) -- z left blank ignores height entirely, then the radius.</p>
          </label>
        )}

        {testSelectorType === 'random' && (
          <label className="field">
            <span>Random % of all lights ({testRandomFraction}%)</span>
            <input
              type="range"
              name="heyhue-scene-test-random-fraction"
              min={0}
              max={100}
              value={testRandomFraction}
              onChange={(e) => setTestRandomFraction(e.target.value)}
            />
            <p className="field-hint">Re-rolled on every change/apply -- not the same subset twice, by design.</p>
          </label>
        )}

        {testSelectorType === 'rotator' && (
          <>
            <label className="field">
              <span>Direction</span>
              <select
                name="heyhue-scene-test-rotator-direction"
                value={testRotatorDirection}
                onChange={(e) => setTestRotatorDirection(e.target.value as 'cw' | 'ccw')}
              >
                <option value="cw">Clockwise</option>
                <option value="ccw">Counterclockwise</option>
              </select>
            </label>
            <label className="field">
              <span>Speed (degrees/second)</span>
              <input
                type="number"
                name="heyhue-scene-test-rotator-speed"
                min={0}
                value={testRotatorDegreesPerSecond}
                onChange={(e) => setTestRotatorDegreesPerSecond(e.target.value)}
              />
              <p className="field-hint">360 = one full rotation per second. Only one light is ever "hit" at a time.</p>
            </label>
            <label className="field">
              <span>Center</span>
              <select
                name="heyhue-scene-test-rotator-center"
                value={testRotatorCenterType}
                onChange={(e) => setTestRotatorCenterType(e.target.value as 'lampsCentroid' | 'roomCenter' | 'fixed')}
              >
                <option value="lampsCentroid">Centroid of matched lamps</option>
                <option value="roomCenter">Room center</option>
                <option value="fixed">Fixed point</option>
              </select>
            </label>
            {testRotatorCenterType === 'fixed' && (
              <div className="tile-button-row">
                <label className="field">
                  <span>x</span>
                  <input
                    type="number"
                    name="heyhue-scene-test-rotator-center-x"
                    step={0.1}
                    value={testRotatorCenterX}
                    onChange={(e) => setTestRotatorCenterX(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span>y</span>
                  <input
                    type="number"
                    name="heyhue-scene-test-rotator-center-y"
                    step={0.1}
                    value={testRotatorCenterY}
                    onChange={(e) => setTestRotatorCenterY(e.target.value)}
                  />
                </label>
                <p className="field-hint">Both 0-1 fractions of the room, same convention every other position field here uses.</p>
              </div>
            )}
            <label className="checkbox-row checkbox-row-field">
              <input
                type="checkbox"
                name="heyhue-scene-test-rotator-equalize"
                checked={testRotatorEqualize}
                onChange={(e) => setTestRotatorEqualize(e.target.checked)}
              />
              Equalize time for each step
            </label>
            <p className="field-hint">
              Real angle still decides the order, but each light gets an equal-length turn instead of one proportional to
              its own real angular gap -- fixes uneven hand-off timing for lights clustered close together (e.g. several
              bulbs in one ceiling fixture). Also what makes a "Pulse" effect's own timing line up with each light's turn.
            </p>
            <p className="field-hint">
              Sweeps through every matched light in a fixed order, one at a time -- the effect only ever applies to whichever
              light is currently "hit." Scoped to lights positioned in this room/zone; v1 doesn't yet support a center
              spanning multiple selected rooms at once.
            </p>
          </>
        )}
          </>
        )}

        {ruleGenStep === 'modifiers' && (
          <>
        <div className="field">
          <span data-help-key="heyhue-scene-test-modifiers">Modifiers{testModifiers.length > 0 ? ` (${testModifiers.length})` : ''}</span>
          {testModifiers.length > 0 && (
            <ul className="heyhue-scene-rules">
              {testModifiers.map((modifier, i) => (
                <li key={i} className={`heyhue-scene-rule${testEditingModifierIndex === i ? ' editing' : ''}`}>
                  <button type="button" className="link-button" onClick={() => loadModifierDraft(modifier, i)}>
                    {describeModifier(modifier, unitSystem)}
                  </button>
                  <button type="button" className="icon-button" aria-label="Remove modifier" onClick={() => removeModifier(i)}>
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="field">
            <select
              name="heyhue-scene-test-add-modifier"
              value={testModifierDraftType}
              onChange={(e) => e.target.value && setTestModifierDraftType(e.target.value as Modifier['type'])}
            >
              <option value="" disabled>
                Type
              </option>
              {(['timeRange', 'sensorThreshold', 'binaryState'] as const).map((t) => (
                <option key={t} value={t}>
                  {t === 'timeRange' ? 'Time range' : t === 'sensorThreshold' ? 'Sensor threshold' : 'Sensor on/off state'}
                </option>
              ))}
            </select>
          </div>

          {testModifierDraftType !== '' && (
            <div className="field">
              {testModifierDraftType === 'timeRange' && (
                <>
                  <label className="field">
                    <span>Between</span>
                    <div className="tile-button-row">
                      <button
                        type="button"
                        className="link-button"
                        data-help-key="heyhue-scene-test-modifier-time-range"
                        onClick={() => setTestModTimePickerOpen('start')}
                      >
                        {formatTime(Number(testModTimeStart.split(':')[0]), Number(testModTimeStart.split(':')[1]), timeFormat)}
                      </button>
                      <span className="field-hint">and</span>
                      <button
                        type="button"
                        className="link-button"
                        data-help-key="heyhue-scene-test-modifier-time-range"
                        onClick={() => setTestModTimePickerOpen('end')}
                      >
                        {formatTime(Number(testModTimeEnd.split(':')[0]), Number(testModTimeEnd.split(':')[1]), timeFormat)}
                      </button>
                    </div>
                    <p className="field-hint">
                      End before start (e.g. 22:00-06:00) spans midnight. Leave every day checked below for "every day".
                    </p>
                  </label>
                  <div className="weekday-picker" role="group" aria-label="Days of the week" data-help-key="heyhue-scene-test-modifier-time-days">
                    {WEEKDAY_LABELS.map((label, day) => (
                      <button
                        key={day}
                        type="button"
                        className="weekday-picker-day"
                        aria-pressed={testModTimeDays.length === 0 || testModTimeDays.includes(day)}
                        onClick={() =>
                          setTestModTimeDays((prev) => {
                            const effective = prev.length === 0 ? [0, 1, 2, 3, 4, 5, 6] : prev
                            return effective.includes(day) ? effective.filter((d) => d !== day) : [...effective, day].sort()
                          })
                        }
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </>
              )}

              {testModifierDraftType === 'sensorThreshold' && (
                <>
                  <label className="field">
                    <span>Sensor</span>
                    <select
                      name="heyhue-scene-test-modifier-sensor-field"
                      value={testModSensorField}
                      onChange={(e) => setTestModSensorField(e.target.value as 'temperature' | 'light_level')}
                    >
                      <option value="temperature">Temperature</option>
                      <option value="light_level">Light level</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>Condition</span>
                    <div className="tile-button-row">
                      <select
                        name="heyhue-scene-test-modifier-sensor-op"
                        value={testModSensorOp}
                        onChange={(e) => setTestModSensorOp(e.target.value as typeof testModSensorOp)}
                      >
                        <option value="<">&lt;</option>
                        <option value="<=">&lt;=</option>
                        <option value=">">&gt;</option>
                        <option value=">=">&gt;=</option>
                        <option value="==">=</option>
                      </select>
                      <input
                        type="number"
                        name="heyhue-scene-test-modifier-sensor-value"
                        value={testModSensorField === 'temperature' ? celsiusStringToInputValue(testModSensorValue, unitSystem) : testModSensorValue}
                        onChange={(e) => {
                          const raw = e.target.value
                          setTestModSensorValue(testModSensorField === 'temperature' ? inputValueToCelsiusString(raw, unitSystem) : raw)
                        }}
                      />
                    </div>
                    <p className="field-hint">
                      {testModSensorField === 'temperature'
                        ? temperatureUnitLabel(unitSystem)
                        : 'raw light-level units, as the bridge reports them'}{' '}
                      -- averaged
                      across every matched sensor if more than one.
                    </p>
                  </label>
                </>
              )}

              {testModifierDraftType === 'binaryState' && (
                <>
                  <label className="field">
                    <span>Sensor</span>
                    <select
                      name="heyhue-scene-test-modifier-binary-field"
                      value={testModBinaryField}
                      onChange={(e) => setTestModBinaryField(e.target.value as 'motion' | 'contact' | 'tamper')}
                    >
                      <option value="motion">Motion</option>
                      <option value="contact">Contact</option>
                      <option value="tamper">Tamper</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>Only while</span>
                    <select
                      name="heyhue-scene-test-modifier-binary-only-while"
                      value={testModBinaryValue ? '1' : '0'}
                      onChange={(e) => setTestModBinaryValue(e.target.value === '1')}
                    >
                      {testModBinaryField === 'motion' && (
                        <>
                          <option value="1">Motion detected</option>
                          <option value="0">No motion</option>
                        </>
                      )}
                      {testModBinaryField === 'contact' && (
                        <>
                          <option value="1">Closed</option>
                          <option value="0">Open</option>
                        </>
                      )}
                      {testModBinaryField === 'tamper' && (
                        <>
                          <option value="1">Tampered</option>
                          <option value="0">Not tampered</option>
                        </>
                      )}
                    </select>
                  </label>
                </>
              )}

              <div className="dialog-actions">
                <button type="button" data-help-key="heyhue-scene-test-add-modifier-save" onClick={commitModifierDraft}>
                  {testEditingModifierIndex !== null ? 'Save modifier' : 'Add modifier'}
                </button>
                <button type="button" data-help-key="heyhue-scene-test-modifier-cancel" onClick={resetModifierDraftFields}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
          </>
        )}

        {ruleGenStep === 'effect' && (
          <>
        <label className="field">
          <span>Effect</span>
          <select name="heyhue-scene-test-effect-type" value={testEffectType} onChange={(e) => setTestEffectType(e.target.value as typeof testEffectType)}>
            <option value="none">None</option>
            <option value="flat">Flat color</option>
            <option value="gradient">Gradient (by position)</option>
            <option value="palette">Palette (round-robin)</option>
            <option value="sparkle">Sparkle (random per light)</option>
            <option value="colorLoop">Color loop</option>
            <option value="lightGradient">Gradient (static, for gradient lights)</option>
            <option value="gradientLoop">Gradient loop (for gradient lights)</option>
            <option value="pulse">Pulse (brightness 0 → full → 0)</option>
          </select>
        </label>

        {testEffectType === 'flat' && (
          <>
            <ColorStopListEditor colors={testFlatColors} onUpdate={updateFlatColor} onAdd={addFlatColor} onRemove={removeFlatColor} />
            <p className="field-hint">
              One color applies to every matched light. More than one assigns round-robin, in a stable name-sorted order --
              the 5th light wraps back to color #1, and so on (same as Palette below).
            </p>
          </>
        )}

        {testEffectType === 'gradient' && (
          <>
            <label className="field">
              <span>Axis</span>
              <select name="heyhue-scene-test-gradient-axis" value={testGradientAxis} onChange={(e) => setTestGradientAxis(e.target.value as 'x' | 'y' | 'z')}>
                <option value="x">x</option>
                <option value="y">y</option>
                <option value="z">z</option>
              </select>
            </label>
            <div className="tile-button-row">
              {testGradientStops.map((stop, i) => (
                <div key={i}>
                  <span className="field-hint">Stop at {stop.at}</span>
                  <input
                    type="number"
                    name={i < 2 ? `heyhue-scene-test-gradient-stop-${i}-at` : undefined}
                    min={0}
                    max={1}
                    step={0.1}
                    value={stop.at}
                    onChange={(e) => updateGradientStop(i, { at: Number(e.target.value) })}
                  />
                  <ColorModePicker color={stop.color} onChange={(color) => updateGradientStop(i, { color })} />
                  {testGradientStops.length > 2 && (
                    <button type="button" className="icon-button" aria-label="Remove stop" onClick={() => removeGradientStop(i)}>
                      ✕
                    </button>
                  )}
                </div>
              ))}
            </div>
            <button type="button" data-help-key="heyhue-scene-test-gradient-add-stop" onClick={addGradientStop}>
              Add stop
            </button>
          </>
        )}

        {(testEffectType === 'palette' || testEffectType === 'sparkle') && (
          <>
            <ColorStopListEditor colors={testPaletteColors} onUpdate={updatePaletteColor} onAdd={addPaletteColor} onRemove={removePaletteColor} />
            <p className="field-hint">
              {testEffectType === 'palette'
                ? 'Assigns these colors round-robin, in a stable name-sorted order -- the same light always gets the same color for a given match set.'
                : 'Each light independently picks one of these at random, re-rolled every "Every (ms)" below.'}
            </p>
            {testEffectType === 'sparkle' && (
              <label className="field">
                <span>Every (ms)</span>
                <input
                  type="number"
                  name="heyhue-scene-test-sparkle-speed"
                  min={50}
                  value={testSparkleEveryMs}
                  onChange={(e) => setTestSparkleEveryMs(e.target.value)}
                />
              </label>
            )}
          </>
        )}

        {testEffectType === 'colorLoop' && (
          <>
            <div className="color-mode-tabs">
              <button
                type="button"
                className={colorLoopEditingEnd ? undefined : 'active'}
                data-help-key="heyhue-scene-test-colorloop-start-end"
                onClick={() => setColorLoopEditingEnd(false)}
              >
                Start color
              </button>
              <button
                type="button"
                className={colorLoopEditingEnd ? 'active' : undefined}
                data-help-key="heyhue-scene-test-colorloop-start-end"
                onClick={() => setColorLoopEditingEnd(true)}
              >
                End color
              </button>
            </div>
            <p className="field-hint">
              The Nth start color pairs with the Nth end color, for the same light -- adding/removing a color here adds/removes on
              BOTH tabs together, so they always stay paired up.
            </p>
            {!colorLoopEditingEnd && (
              <ColorStopListEditor
                colors={testColorLoopStartColors}
                onUpdate={updateColorLoopStartColor}
                onAdd={addColorLoopColor}
                onRemove={removeColorLoopColor}
              />
            )}
            {colorLoopEditingEnd && (
              <ColorStopListEditor
                colors={testColorLoopEndColors}
                onUpdate={updateColorLoopEndColor}
                onAdd={addColorLoopColor}
                onRemove={removeColorLoopColor}
              />
            )}
            <p className="field-hint">
              One color applies to every matched light. More than one assigns round-robin, in a stable name-sorted order --
              start and end lists are independent, each wrapping on its own length.
            </p>
            <label className="field">
              <span>Every (ms)</span>
              <input
                type="number"
                name="heyhue-scene-test-colorloop-speed"
                min={50}
                value={testColorLoopEveryMs}
                onChange={(e) => setTestColorLoopEveryMs(e.target.value)}
              />
            </label>
            <label className="checkbox-row checkbox-row-field">
              <input
                type="checkbox"
                name="heyhue-scene-test-colorloop-fading"
                checked={testColorLoopFading}
                onChange={(e) => setTestColorLoopFading(e.target.checked)}
              />
              Fading (smooth transition, not a snap)
            </label>
            <label className="checkbox-row checkbox-row-field">
              <input
                type="checkbox"
                name="heyhue-scene-test-colorloop-bounce"
                checked={testColorLoopBounce}
                onChange={(e) => setTestColorLoopBounce(e.target.checked)}
              />
              Bounce (ease back to start instead of jumping)
            </label>
          </>
        )}

        {(testEffectType === 'gradientLoop' || testEffectType === 'lightGradient') && (
          <>
            <p className="field-hint">
              {testEffectType === 'lightGradient'
                ? 'A single gradient-capable light\'s own internal gradient, fixed (not animated) -- only matches resources with the gradient capability. Same configuration a real gradient light\'s own "Style" screen offers (Linear/Mirrored/Diffuse/Segmented); the bridge itself handles all the actual blending/mirroring/segmenting from this ordered color list, nothing resampled on HeyHue\'s own side.'
                : "Animates a single gradient-capable light's own internal gradient by rotating this ordered color list over time -- only matches resources with the gradient capability. The bridge always maps list order to its own physical points, so rotating the list is what makes the colors visibly travel along the light."}
            </p>
            <label className="field">
              <span>Style</span>
              <select
                name="heyhue-scene-test-gradientloop-style"
                value={testGradientLoopStyle}
                onChange={(e) => changeTestGradientLoopStyle(e.target.value as GradientStyle)}
              >
                {(Object.keys(GRADIENT_STYLES) as GradientStyle[]).map((style) => (
                  <option key={style} value={style}>
                    {GRADIENT_STYLES[style].label}
                  </option>
                ))}
              </select>
            </label>
            <p className="field-hint">
              {GRADIENT_STYLES[testGradientLoopStyle].minColors === GRADIENT_STYLES[testGradientLoopStyle].maxColors
                ? `${testGradientLoopStyle === 'linear' ? 'Linear' : 'Mirrored'} is always exactly ${GRADIENT_STYLES[testGradientLoopStyle].minColors} colors (confirmed against the real app) -- no add/remove here.`
                : `${GRADIENT_STYLES[testGradientLoopStyle].minColors}-${GRADIENT_STYLES[testGradientLoopStyle].maxColors} colors for this style.`}
            </p>
            <GradientWheelPicker
              colors={testGradientLoopColors}
              minColors={GRADIENT_STYLES[testGradientLoopStyle].minColors}
              maxColors={GRADIENT_STYLES[testGradientLoopStyle].maxColors}
              onChange={setTestGradientLoopColors}
            />
            <label className="checkbox-row checkbox-row-field">
              <input
                type="checkbox"
                name="heyhue-scene-test-gradientloop-reversed"
                checked={testGradientLoopReversed}
                onChange={(e) => setTestGradientLoopReversed(e.target.checked)}
              />
              Reversed order
            </label>
            {testEffectType === 'gradientLoop' && (
              <>
                <label className="field">
                  <span>Every (ms)</span>
                  <input
                    type="number"
                    name="heyhue-scene-test-gradientloop-style-speed"
                    min={50}
                    value={testGradientLoopEveryMs}
                    onChange={(e) => setTestGradientLoopEveryMs(e.target.value)}
                  />
                </label>
                <label className="checkbox-row checkbox-row-field">
                  <input type="checkbox" checked={testGradientLoopBounce} onChange={(e) => setTestGradientLoopBounce(e.target.checked)} />
                  Inverse at the end (unchecked loops back to the start instead)
                </label>
              </>
            )}
          </>
        )}

        {testEffectType === 'pulse' && (
          <>
            <ColorStopListEditor colors={testPulseColors} onUpdate={updatePulseColor} onAdd={addPulseColor} onRemove={removePulseColor} />
            <label className="field">
              <span>Animation duration (ms)</span>
              <input
                type="number"
                name="heyhue-scene-test-pulse-duration"
                min={50}
                value={testPulseEveryMs}
                onChange={(e) => setTestPulseEveryMs(e.target.value)}
              />
              <p className="field-hint">The full 0 → full → 0 cycle, not a repeat interval -- e.g. 1000 means one second, up and back down.</p>
            </label>
            <label className="checkbox-row checkbox-row-field">
              <input
                type="checkbox"
                name="heyhue-scene-test-pulse-fading"
                checked={testPulseFading}
                onChange={(e) => setTestPulseFading(e.target.checked)}
              />
              Fading (smooth ramp, not a snap)
            </label>
            <p className="field-hint">
              Built to pair with a Rotator selector: check "Equalize time for each step" there and set this duration to
              match each light's own equal turn length, and every light's pulse lines up with its own turn automatically.
            </p>
          </>
        )}
          </>
        )}

        <div className="dialog-actions">
          <button
            type="button"
            data-help-key="heyhue-scene-create-rule"
            onClick={handleAddRule}
            disabled={createRuleDisabled}
            title={createRuleTooltip}
          >
            {savingRules ? (editingRuleId ? 'Updating…' : 'Creating…') : editingRuleId ? 'Update rule' : 'Create rule'}
          </button>
          {editingRuleId && (
            <button type="button" data-help-key="heyhue-scene-cancel-edit-rule" onClick={handleCancelEditRule} disabled={savingRules}>
              Cancel edit
            </button>
          )}
        </div>
      </fieldset>
      </div>

      <div className="scene-edit-form-step-col">
      {(rules.length > 0 || rulesError) && (
      <fieldset className="field">
        <legend>Rules ({rules.length})</legend>
        {rules.length > 0 && showDynamicControls && (
          <>
            <button
              type="button"
              className={`tile-button${previewing ? ' active' : ''}`}
              data-help-key="heyhue-scene-rules-preview"
              onClick={() => setPreviewing((p) => !p)}
            >
              {previewing ? 'Stop preview' : 'Preview'}
            </button>
            <p className="field-hint">
              Animates every rule's own swatches below locally, using this scene's own Dynamic speed (set in "Scene settings"
              below) -- no room or real light touched.
            </p>
          </>
        )}
        {rules.length > 0 && workingGroups.length > 0 && (
          <p className="field-hint">Dimmed rules don't match any light in the room(s)/zone(s) currently selected below.</p>
        )}
        {rulesError && (
          <p role="alert" className="field-hint">
            {rulesError}
          </p>
        )}
        {rules.length > 1 && rules.some((r) => r.selector.type === 'all') && (
          <p role="alert" className="field-hint">
            "all lights" is paired with another rule here -- whichever one comes LAST wins on every light they both
            match, so the other rule may be silently doing nothing for some or all of its own lights.
          </p>
        )}
        {rules.length === 0 ? (
          <p className="field-hint">No rules yet -- build one above and add it.</p>
        ) : (
          <ul className="heyhue-scene-rules">
            {rules.map((rule, i) => {
              const swatchEntries = previewing
                ? previewSwatchColors(rule.effect, previewElapsedMs)
                : effectSwatchColors(rule.effect).map((color) => ({ color, brightness: 100 }))
              const rotatorPreview = previewing ? (rotatorPreviewResults.get(rule.id) ?? null) : null
              const timingCaption = previewing
                ? [
                    rule.selector.type === 'rotator' ? rotatorTimingCaption(rule.selector, speedToTickIntervalMs(sceneSpeed)) : null,
                    effectTimingCaption(rule.effect, speedToTickIntervalMs(sceneSpeed)),
                  ]
                    .filter((line): line is string => line !== null)
                    .join(' / ')
                : ''
              const unmatched = workingGroups.length > 0 && !ruleHasMatchAnywhere[i]
              return (
                <li
                  key={rule.id}
                  className={`heyhue-scene-rule${editingRuleId === rule.id ? ' editing' : ''}${unmatched ? ' unmatched' : ''}`}
                >
                  <span className="heyhue-scene-rule-desc">
                    {describeSelectorShort(rule.selector)}
                    {rule.modifiers && rule.modifiers.length > 0 && ` (${rule.modifiers.map((m) => describeModifier(m, unitSystem)).join(', ')})`} →{' '}
                    {describeEffectShort(rule.effect)}
                  </span>
                  <div className="heyhue-scene-rule-actions">
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="Edit rule"
                      data-help-key="heyhue-scene-rule-edit"
                      onClick={() => handleEditRule(rule)}
                      disabled={savingRules}
                    >
                      ✎
                    </button>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="Remove rule"
                      data-help-key="heyhue-scene-rule-remove"
                      onClick={() => handleRemoveRule(rule.id)}
                      disabled={savingRules}
                    >
                      ✕
                    </button>
                  </div>
                  {rotatorPreview ? (
                    <div className="heyhue-scene-rotator-preview" aria-hidden="true">
                      <span
                        className="heyhue-scene-rotator-center"
                        style={{ left: `${rotatorPreview.center.x * 100}%`, top: `${rotatorPreview.center.y * 100}%` }}
                      />
                      {rotatorPreview.walls.map(({ id, x, y, color, brightness }) => (
                        <span
                          key={id}
                          className={`heyhue-scene-rotator-dot${color ? '' : ' off'}`}
                          style={{
                            left: `${x * 100}%`,
                            top: `${y * 100}%`,
                            background: color ? rgbToCss([color.r, color.g, color.b]) : undefined,
                            opacity: color ? Math.max(0.15, brightness / 100) : undefined,
                          }}
                        />
                      ))}
                    </div>
                  ) : (
                    swatchEntries.length > 0 && (
                      <div className="heyhue-scene-rule-swatches">
                        {swatchEntries.map(({ color, brightness }, i) => (
                          <span
                            key={i}
                            className="scene-swatch"
                            style={{ background: rgbToCss([color.r, color.g, color.b]), opacity: previewing ? Math.max(0.15, brightness / 100) : undefined }}
                            aria-hidden="true"
                          />
                        ))}
                      </div>
                    )
                  )}
                  {timingCaption && <p className="field-hint">{timingCaption}</p>}
                </li>
              )
            })}
          </ul>
        )}
      </fieldset>
      )}

      <fieldset className="field">
        <legend>Scene settings</legend>
        <label className="field">
          <span>API Type</span>
          <select
            name="edit-heyhue-scene-streaming-mode"
            value={streamingMode ?? ''}
            onChange={(e) => setStreamingMode(e.target.value === '' ? undefined : (e.target.value as 'dtls' | 'rest'))}
          >
            <option value="">Automatic</option>
            <option value="dtls">StreamingAPI</option>
            <option value="rest">REST</option>
          </select>
        </label>
        <label className="field">
          <span>Brightness ({sceneBrightness}%)</span>
          <input
            type="range"
            name="edit-heyhue-scene-brightness"
            min={0}
            max={100}
            value={sceneBrightness}
            onChange={(e) => setSceneBrightness(Number(e.target.value))}
          />
        </label>
        {showDynamicControls && (
          <>
            <label className="field">
              <span>Dynamic speed ({Math.round(sceneSpeed * 100)}%)</span>
              <input
                type="range"
                name="edit-heyhue-scene-speed"
                min={0}
                max={100}
                value={Math.round(sceneSpeed * 100)}
                onChange={(e) => setSceneSpeed(Number(e.target.value) / 100)}
              />
            </label>
            <label className="checkbox-row checkbox-row-field">
              <input type="checkbox" name="edit-heyhue-scene-auto-dynamic" checked={sceneAutoDynamic} onChange={(e) => setSceneAutoDynamic(e.target.checked)} />
              Play on apply
            </label>
          </>
        )}
      </fieldset>
      </div>

      {rules.length > 0 && (
        <fieldset className="field">
          <legend>Groups</legend>
          <SceneTargetPicker
            rooms={rooms}
            zones={zones}
            devices={devices}
            lights={lights}
            value={targetSelection}
            onChange={setTargetSelection}
            matchedRuleDescriptionsByGroupId={matchedRuleDescriptionsByGroupId}
            overrideExistsByGroupId={overrideExistsByGroupId}
            onOverrideBadgeClick={() => setOverrideModeDismissed(true)}
            onClearOverride={(groupId) => void handleClearOverride(groupId)}
          />

          <div className="dialog-actions">
            <button
              type="button"
              data-help-key="heyhue-scene-groups-apply"
              onClick={() => void handleApply()}
              disabled={applying || workingGroups.length === 0}
            >
              {applying ? 'Applying…' : 'Apply directly to a group'}
            </button>
            {workingGroups.length > 0 && (
              <>
                <button
                  type="button"
                  data-help-key="heyhue-scene-groups-play"
                  onClick={() => void handleActivate()}
                  disabled={activating || activeTargetCount === workingGroups.length}
                >
                  {activating && activeTargetCount < workingGroups.length ? 'Starting…' : 'Play'}
                </button>
                <button
                  type="button"
                  data-help-key="heyhue-scene-groups-stop"
                  onClick={() => void handleDeactivate()}
                  disabled={activating || activeTargetCount === 0}
                >
                  Stop
                </button>
                <button
                  type="button"
                  data-help-key="heyhue-scene-groups-override"
                  onClick={() => void handleSaveOverride()}
                  disabled={savingOverride}
                >
                  {savingOverride ? 'Saving…' : 'Manual group override'}
                </button>
              </>
            )}
          </div>

          {activeTargetCount > 0 && activeTargetCount < workingGroups.length && (
            <p className="field-hint">{`Playing in ${activeTargetCount} of ${workingGroups.length}.`}</p>
          )}
          {applyError && (
            <p role="alert" className="field-hint">
              {applyError}
            </p>
          )}
          {activateError && (
            <p role="alert" className="field-hint">
              {activateError}
            </p>
          )}
          {overrideError && (
            <p role="alert" className="field-hint">
              {overrideError}
            </p>
          )}
          {overrideSaved && !overrideError && <p className="field-hint">Saved.</p>}
        </fieldset>
      )}
      </div>

      {error && (
        <p role="alert" className="field">
          {error}
        </p>
      )}

      <div className="dialog-actions">
        <button
          type="button"
          className="button-danger"
          data-help-key="heyhue-scene-edit-delete"
          onClick={onRequestDelete}
          disabled={submitting}
        >
          Delete
        </button>
        <button type="submit" data-help-key="heyhue-scene-edit-save" disabled={submitting || !name.trim()}>
          {submitting ? 'Saving…' : 'Save'}
        </button>
      </div>

      <TimeSlotPicker
        open={testModTimePickerOpen !== null}
        initialHour={Number((testModTimePickerOpen === 'end' ? testModTimeEnd : testModTimeStart).split(':')[0])}
        initialMinute={Number((testModTimePickerOpen === 'end' ? testModTimeEnd : testModTimeStart).split(':')[1])}
        timeFormat={timeFormat}
        onConfirm={(hour, minute) => {
          const value = formatTime(hour, minute, '24h')
          if (testModTimePickerOpen === 'end') setTestModTimeEnd(value)
          else setTestModTimeStart(value)
        }}
        onClose={() => setTestModTimePickerOpen(null)}
      />
    </form>
  )
}

function heyHueSceneSwatchBackground(scene: HeyHueScene): string | undefined {
  const { rules } = parseSceneContent(scene.content)
  const colors = rules.flatMap((rule) => effectSwatchColors(rule.effect))
  if (colors.length === 0) return undefined
  return `linear-gradient(to right, ${colors.map((c) => rgbToCss([c.r, c.g, c.b])).join(', ')})`
}

function HeyHueSceneEntryRow({
  scene,
  onEdit,
  onRequestDelete,
  onRequestApiSandbox,
}: {
  scene: HeyHueScene
  onEdit: (scene: HeyHueScene) => void
  onRequestDelete: (scene: HeyHueScene) => void
  onRequestApiSandbox: (input: { resource: string; id?: string }) => void
}) {
  const isDesktop = useMediaQuery('(min-width: 721px)')
  const swatchBackground = useMemo(() => heyHueSceneSwatchBackground(scene), [scene])
  const swatchSlot = (
    <span className="list-row-switch">
      <span
        className={`scene-swatch${swatchBackground ? '' : ' scene-swatch-empty'}`}
        style={swatchBackground ? { background: swatchBackground } : undefined}
        data-help-key="heyhue-scene-row-swatch"
        aria-hidden="true"
      />
    </span>
  )
  const editButton = (
    <button type="button" className="icon-button" aria-label="Edit scene" data-help-key="heyhue-scene-row-edit" onClick={() => onEdit(scene)}>
      ✎
    </button>
  )
  const label = <div className="list-row-label">{scene.name}</div>
  const idButton = <ResourceIdButton resource="heyhue-scenes" id={scene.id} onRequestApiSandbox={onRequestApiSandbox} />
  const handleRemoveClick = () => onRequestDelete(scene)

  return (
    <div className="list-row-wrap">
      {isDesktop ? (
        <div className="list-row-grid">
          {swatchSlot}
          {editButton}
          {label}
          {idButton}
          <button type="button" className="button-danger list-row-remove" data-help-key="heyhue-scene-row-remove" onClick={handleRemoveClick}>
            Remove
          </button>
        </div>
      ) : (
        <div className="mobile-row-stack">
          <div className="mobile-row-stack-content">
            <div className="list-row-label-line">
              {swatchSlot}
              {editButton}
              {label}
            </div>
            {idButton}
          </div>
          <button
            type="button"
            className="icon-button mobile-row-stack-action"
            aria-label="Remove"
            data-help-key="heyhue-scene-row-remove"
            onClick={handleRemoveClick}
          >
            ✕
          </button>
        </div>
      )}
    </div>
  )
}

function SceneEntryRow({
  scene,
  groupNames,
  onEdit,
  onRequestDelete,
  onRequestApiSandbox,
}: {
  scene: BridgeScene
  groupNames: Map<string, string>
  onEdit: (scene: BridgeScene) => void
  onRequestDelete: (scene: BridgeScene) => void
  onRequestApiSandbox: (input: { resource: string; id?: string }) => void
}) {
  const name = scene.metadata?.name ?? `Scene ${scene.id}`
  const groupName = scene.group ? (groupNames.get(scene.group.rid) ?? scene.group.rid) : undefined
  const isDesktop = useMediaQuery('(min-width: 721px)')

  const swatchColor = useMemo(
    () => swatchColorForScene(sceneLightStatesFromV2Actions((scene.actions ?? []) as V2SceneAction[])),
    [scene.actions],
  )

  const swatchSlot = (
    <span className="list-row-switch">
      <span
        className={`scene-swatch${swatchColor ? '' : ' scene-swatch-empty'}`}
        style={swatchColor ? { background: swatchColor } : undefined}
        data-help-key="scene-row-swatch"
        aria-hidden="true"
      />
    </span>
  )

  const editButton = (
    <button type="button" className="icon-button" aria-label="Edit scene" data-help-key="scene-row-edit" onClick={() => onEdit(scene)}>
      ✎
    </button>
  )

  const label = (
    <div className="list-row-label">
      {name}
      {groupName && <span className="entry-label-type"> ({groupName})</span>}
    </div>
  )

  const idButton = <ResourceIdButton resource="scene" id={scene.id} onRequestApiSandbox={onRequestApiSandbox} />

  const handleRemoveClick = () => onRequestDelete(scene)

  return (
    <div className="list-row-wrap">
      {isDesktop ? (
        <div className="list-row-grid">
          {swatchSlot}
          {editButton}
          {label}
          {idButton}
          <button type="button" className="button-danger list-row-remove" data-help-key="scene-row-remove" onClick={handleRemoveClick}>
            Remove
          </button>
        </div>
      ) : (
        <div className="mobile-row-stack">
          <div className="mobile-row-stack-content">
            <div className="list-row-label-line">
              {swatchSlot}
              {editButton}
              {label}
            </div>
            {idButton}
          </div>
          <button
            type="button"
            className="icon-button mobile-row-stack-action"
            aria-label="Remove"
            data-help-key="scene-row-remove"
            onClick={handleRemoveClick}
          >
            ✕
          </button>
        </div>
      )}
    </div>
  )
}

function SceneEditForm({
  scene,
  groupName,
  rooms,
  zones,
  devices,
  lights,
  source,
  onClose,
  onChanged,
  onRequestDelete,
}: {
  scene: BridgeScene
  groupName: string | undefined
  rooms: BridgeGroup[]
  zones: BridgeGroup[]
  devices: Device[]
  lights: BridgeLightRef[]
  source: BridgeSource
  onClose: () => void
  onChanged: () => void
  onRequestDelete: () => void
}) {
  const initialName = scene.metadata?.name ?? `Scene ${scene.id}`
  const [name, setName] = useState(initialName)
  const initialBrightness = representativeSceneBrightness(scene)
  const [brightness, setBrightness] = useState(initialBrightness)
  const [speed, setSpeed] = useState(scene.speed ?? 0.5)
  const [autoDynamic, setAutoDynamic] = useState(scene.auto_dynamic ?? false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [updatingState, setUpdatingState] = useState(false)
  const [updateError, setUpdateError] = useState<string | null>(null)
  const [updated, setUpdated] = useState(false)

  const connectedLights = useMemo(() => {
    const actions = (scene.actions ?? []) as SceneAction[]
    return actions.map((a) => {
      const state = sceneLightStatesFromV2Actions([a as V2SceneAction])[a.target.rid] ?? {}
      const dimming = a.action?.dimming as { brightness?: number } | undefined
      return {
        id: a.target.rid,
        name: lights.find((l) => l.id === a.target.rid)?.metadata?.name ?? a.target.rid,
        color: colorForState(state),
        rgb: colorForStateRgb(state) ?? ([255, 255, 255] as [number, number, number]),
        brightness: dimming?.brightness ?? 100,
      }
    })
  }, [scene.actions, lights])

  const [editingLightId, setEditingLightId] = useState<string | null>(null)
  const [editLightColor, setEditLightColor] = useState<RgbColor>({ r: 255, g: 255, b: 255 })
  const [editLightBrightness, setEditLightBrightness] = useState(100)
  const [applyingLight, setApplyingLight] = useState(false)
  const [applyLightError, setApplyLightError] = useState<string | null>(null)

  const releaseSceneGroup = async () => {
    const group = scene.group
    if (!group || !isReleaseTargetType(group.rtype)) return
    const lightIds = resolveGroupLightIds({ id: group.rid, rtype: group.rtype }, rooms, zones, devices)
    await releaseLightsForChange(source, lightIds, { targetId: group.rid, everyTarget: group.rtype === 'bridge_home' })
  }

  const handleToggleLightEdit = (light: (typeof connectedLights)[number]) => {
    if (editingLightId === light.id) {
      setEditingLightId(null)
      return
    }
    setEditingLightId(light.id)
    setEditLightColor({ r: light.rgb[0], g: light.rgb[1], b: light.rgb[2] })
    setEditLightBrightness(light.brightness)
    setApplyLightError(null)
  }

  const handleApplyLightEdit = async () => {
    if (!editingLightId) return
    setApplyingLight(true)
    setApplyLightError(null)
    try {
      const [x, y] = rgbToXy(editLightColor.r, editLightColor.g, editLightColor.b)
      await setBridgeSceneLightAction(source, scene, editingLightId, { x, y }, editLightBrightness)
      await releaseSceneGroup()
      await recallBridgeScene(source, scene.id)
      onChanged()
      setEditingLightId(null)
    } catch (err) {
      setApplyLightError(err instanceof Error ? err.message : 'Failed to update light')
    } finally {
      setApplyingLight(false)
    }
  }

  const handleUpdateWithCurrentState = async () => {
    setUpdatingState(true)
    setUpdateError(null)
    setUpdated(false)
    try {
      await updateBridgeSceneWithCurrentState(source, scene, rooms, zones, devices, lights)
      await releaseSceneGroup()
      await recallBridgeScene(source, scene.id)
      onChanged()
      setUpdated(true)
    } catch (err) {
      setUpdateError(err instanceof Error ? err.message : 'Failed to update scene')
    } finally {
      setUpdatingState(false)
    }
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return

    setSubmitting(true)
    setError(null)
    try {
      await Promise.all([renameBridgeScene(source, scene.id, trimmed), setBridgeSceneDynamics(source, scene.id, speed, autoDynamic)])
      if (brightness !== initialBrightness) {
        await scaleBridgeSceneBrightness(source, scene, brightness)
        await releaseSceneGroup()
        await recallBridgeScene(source, scene.id)
      }
      onChanged()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save')
      setSubmitting(false)
    }
  }

  return (
    <form className="scene-edit-form" onSubmit={handleSubmit}>
      <label className="field">
        <span>Name</span>
        <input type="text" name="edit-scene-name" value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
      </label>

      <fieldset className="field">
        <legend>Scene</legend>

        <label className="field">
          <span>Group</span>
          <input type="text" name="edit-scene-group" value={groupName ?? '—'} disabled />
        </label>
        <p className="field-hint">A scene's Room/Zone can't be changed after it's created.</p>

        <label className="field">
          <span>Scene brightness ({brightness}%)</span>
          <input
            type="range"
            name="edit-scene-brightness"
            min={1}
            max={100}
            value={brightness}
            onChange={(e) => setBrightness(Number(e.target.value))}
          />
        </label>

        <label className="field">
          <span>Dynamic speed ({Math.round(speed * 100)}%)</span>
          <input
            type="range"
            name="edit-scene-speed"
            min={0}
            max={100}
            value={Math.round(speed * 100)}
            onChange={(e) => setSpeed(Number(e.target.value) / 100)}
          />
        </label>

        <label className="checkbox-row checkbox-row-field">
          <input type="checkbox" name="edit-scene-auto-dynamic" checked={autoDynamic} onChange={(e) => setAutoDynamic(e.target.checked)} />
          Autoplay on recall
        </label>

        <div className="field">
          <span>Current state</span>
          <button
            type="button"
            data-help-key="edit-scene-update-current-state"
            onClick={() => void handleUpdateWithCurrentState()}
            disabled={updatingState || !scene.group}
          >
            {updatingState ? 'Updating…' : 'Update scene with current state'}
          </button>
          <p className="field-hint">Saves every light's current state as this scene's new baseline.</p>
          {updateError && (
            <p role="alert" className="field-hint">
              {updateError}
            </p>
          )}
          {updated && !updateError && <p className="field-hint">Updated.</p>}
        </div>

        {connectedLights.length > 0 && (
          <div className="field">
            <span>Connected lights</span>
            <div className="scene-connected-lights">
              {connectedLights.map((light) => (
                <button
                  key={light.id}
                  type="button"
                  className={`scene-connected-light${editingLightId === light.id ? ' active' : ''}`}
                  data-help-key="edit-scene-connected-light"
                  onClick={() => handleToggleLightEdit(light)}
                >
                  <span
                    className={`scene-swatch${light.color ? '' : ' scene-swatch-empty'}`}
                    style={light.color ? { background: light.color } : undefined}
                    aria-hidden="true"
                  />
                  {light.name}
                </button>
              ))}
            </div>

            {editingLightId && (
              <div className="scene-light-editor">
                <ColorModePicker color={editLightColor} onChange={setEditLightColor} />
                <label className="field">
                  <span>Brightness ({editLightBrightness}%)</span>
                  <input
                    type="range"
                    name="edit-scene-light-brightness"
                    min={1}
                    max={100}
                    value={editLightBrightness}
                    onChange={(e) => setEditLightBrightness(Number(e.target.value))}
                  />
                </label>
                {applyLightError && (
                  <p role="alert" className="field-hint">
                    {applyLightError}
                  </p>
                )}
                <div className="dialog-actions">
                  <button
                    type="button"
                    data-help-key="edit-scene-light-editor-cancel"
                    onClick={() => setEditingLightId(null)}
                    disabled={applyingLight}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    data-help-key="edit-scene-light-editor-apply"
                    onClick={() => void handleApplyLightEdit()}
                    disabled={applyingLight}
                  >
                    {applyingLight ? 'Applying…' : 'Apply'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </fieldset>

      {error && (
        <p role="alert" className="field">
          {error}
        </p>
      )}

      <div className="dialog-actions">
        <button type="button" className="button-danger" data-help-key="scene-edit-delete" onClick={onRequestDelete} disabled={submitting}>
          Delete
        </button>
        <button type="submit" data-help-key="scene-edit-save" disabled={submitting || !name.trim()}>
          {submitting ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  )
}

function ConfirmDeleteSceneDialog({
  open,
  name,
  onCancel,
  onConfirm,
}: {
  open: boolean
  name: string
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
      // oxlint-disable-next-line react/set-state-in-effect -- resetting for a fresh scene each time this opens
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
      setError(err instanceof Error ? err.message : 'Failed to delete the scene')
      setSubmitting(false)
    }
  }

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <h3>Delete scene?</h3>
      <p className="field-hint">Delete "{name}"? This cannot be undone.</p>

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
