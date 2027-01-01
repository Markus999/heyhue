import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { Room } from '../api/hueRooms'
import type { BridgeRoom } from '../lib/overviewTypes'
import {
  activateHeyHueScene,
  deactivateHeyHueScene,
  getActiveHeyHueSceneForRoom,
  listHeyHueScenes,
  recordOneShotHeyHueScene,
  type ActiveHeyHueSceneForRoom,
  type HeyHueScene,
} from '../api/hueHeyHueScenes'
import { listDevicePositions } from '../api/hueDevicePositions'
import {
  getBridgeEntertainmentServices,
  getBridgeScenes,
  getCurrentBridgeId,
  recallScene,
  resolveGroupLightIds,
  type BridgeScene,
  type BridgeSource,
} from '../lib/bridgeSource'
import { resolveSceneForTarget } from '../components/ScenePicker'
import { applyNativeSceneOnce, parseSceneContent } from '../lib/sceneApply'
import { releaseLightsForChange } from '../lib/releaseLights'
import { isDynamicEffect } from '../lib/sceneEffects'
import { DEFAULT_WALL_HEIGHT_M } from '../lib/overviewCoords'
import type { Device } from '../api/hueBridge'
import type { SceneFamily } from '../api/hueSceneFamilies'
import type { V2Light } from '../lib/overviewTypes'

const RECALL_RECHECK_DELAY_MS = 600

function lastRecallMs(scene: BridgeScene | null): number | null {
  const raw = (scene?.status as { last_recall?: unknown } | undefined)?.last_recall
  if (typeof raw !== 'string') return null
  const ms = Date.parse(raw)
  return Number.isNaN(ms) ? null : ms
}

function describeRoomScene(
  native: { scene: HeyHueScene; record: ActiveHeyHueSceneForRoom; isDynamic: boolean } | null,
  real: BridgeScene | null,
): { showNative: boolean; displayName: string | null; pausable: boolean } {
  const ticking = native?.record.mode === 'ticking'
  let showNative = native !== null
  if (native && real) {
    const realAt = lastRecallMs(real)
    showNative = realAt !== null && native.record.appliedAt !== null ? native.record.appliedAt >= realAt : ticking
  }
  if (showNative && native) return { showNative, displayName: native.scene.name, pausable: ticking && native.isDynamic }
  return { showNative: false, displayName: real?.metadata?.name ?? null, pausable: real?.status?.active === 'dynamic_palette' }
}

export function useOverviewRoomScenes(
  source: BridgeSource,
  selected: Room | null,
  rooms: Room[] | null,
  scenes: BridgeScene[] | null,
  setScenes: Dispatch<SetStateAction<BridgeScene[] | null>>,
  sceneFamilies: SceneFamily[],
  setSceneFamilies: Dispatch<SetStateAction<SceneFamily[]>>,
  bridgeRooms: BridgeRoom[] | null,
  devices: Device[] | null,
  lights: V2Light[] | null,
  refreshLightsAndGroupedLights: () => Promise<void>,
  setError: (message: string | null) => void,
) {
  const [heyHueScenes, setHeyHueScenes] = useState<HeyHueScene[]>([])
  const [scenePickerBridgeRoomId, setScenePickerBridgeRoomId] = useState<string | null>(null)
  const [nativeRecord, setNativeRecord] = useState<(ActiveHeyHueSceneForRoom & { roomId: string }) | null>(null)
  const nativeRecordWrites = useRef(0)
  const writeNativeRecord: typeof setNativeRecord = (value) => {
    nativeRecordWrites.current++
    setNativeRecord(value)
  }

  useEffect(() => {
    void listHeyHueScenes().then(setHeyHueScenes)
  }, [])

  const sortedSceneFamilies = useMemo(() => [...sceneFamilies].sort((a, b) => a.name.localeCompare(b.name)), [sceneFamilies])

  const sortedHeyHueScenes = useMemo(() => [...heyHueScenes].sort((a, b) => a.name.localeCompare(b.name)), [heyHueScenes])

  const selectedActiveRealScene = useMemo(() => {
    if (!selected?.bridgeRoomId) return null
    const bridgeRoomId = selected.bridgeRoomId
    return (
      (scenes ?? []).find(
        (s) =>
          sortedSceneFamilies.some((f) => f.memberSceneIds.includes(s.id)) &&
          s.group?.rid === bridgeRoomId &&
          s.status?.active &&
          s.status.active !== 'inactive',
      ) ?? null
    )
  }, [selected, sortedSceneFamilies, scenes])

  useEffect(() => {
    let cancelled = false
    const roomId = selected?.bridgeRoomId
    if (!roomId) {
      // oxlint-disable-next-line react/set-state-in-effect -- resetting to null when there's no selected bridge room is intentional here
      setNativeRecord(null)
      return
    }
    void getActiveHeyHueSceneForRoom(roomId).then((record) => {
      if (!cancelled) setNativeRecord({ ...record, roomId })
    })
    return () => {
      cancelled = true
    }
  }, [selected?.bridgeRoomId, scenePickerBridgeRoomId])

  const selectedNativeRecord = nativeRecord && nativeRecord.roomId === selected?.bridgeRoomId ? nativeRecord : null
  const selectedNativeScene = heyHueScenes.find((s) => s.id === selectedNativeRecord?.sceneId) ?? null
  const selectedNativeSceneIsDynamic = useMemo(
    () => (selectedNativeScene ? parseSceneContent(selectedNativeScene.content).rules.some((r) => isDynamicEffect(r.effect)) : false),
    [selectedNativeScene],
  )
  const nativeIsTicking = selectedNativeRecord?.mode === 'ticking'

  const roomLightIds = (bridgeRoomId: string) => resolveGroupLightIds({ id: bridgeRoomId, rtype: 'room' }, bridgeRooms ?? [], [], devices ?? [])

  const oneShotSuperseded = useMemo(() => {
    const bridgeRoomId = selected?.bridgeRoomId
    if (!bridgeRoomId || selectedNativeRecord?.mode !== 'oneShot') return false
    const appliedAt = selectedNativeRecord.appliedAt
    if (appliedAt !== null) {
      const newerRecall = (scenes ?? []).some((s) => {
        if (s.group?.rid !== bridgeRoomId) return false
        const at = lastRecallMs(s)
        return at !== null && at > appliedAt
      })
      if (newerRecall) return true
    }
    const ids = new Set(resolveGroupLightIds({ id: bridgeRoomId, rtype: 'room' }, bridgeRooms ?? [], [], devices ?? []))
    const roomLights = (lights ?? []).filter((l) => ids.has(l.id))
    return roomLights.length > 0 && roomLights.every((l) => l.on?.on === false)
  }, [selected?.bridgeRoomId, selectedNativeRecord, scenes, bridgeRooms, devices, lights])

  const {
    showNative,
    displayName: selectedSceneDisplayName,
    pausable: selectedScenePausable,
  } = describeRoomScene(
    selectedNativeScene && selectedNativeRecord && !oneShotSuperseded
      ? { scene: selectedNativeScene, record: selectedNativeRecord, isDynamic: selectedNativeSceneIsDynamic }
      : null,
    selectedActiveRealScene,
  )

  const forgetNativeRecordFor = (bridgeRoomId: string) => {
    writeNativeRecord((prev) => (prev?.roomId === bridgeRoomId ? { sceneId: null, mode: null, appliedAt: null, roomId: bridgeRoomId } : prev))
  }

  const releaseRoom = async (bridgeRoomId: string) => {
    await releaseLightsForChange(source, roomLightIds(bridgeRoomId), { targetId: bridgeRoomId })
    forgetNativeRecordFor(bridgeRoomId)
  }

  const releaseAllLights = async () => {
    const lightIds = resolveGroupLightIds({ id: '', rtype: 'bridge_home' }, [], [], devices ?? [])
    await releaseLightsForChange(source, lightIds, { everyTarget: true })
    writeNativeRecord((prev) => (prev ? { sceneId: null, mode: null, appliedAt: null, roomId: prev.roomId } : prev))
  }

  const refreshNativeRecord = async () => {
    const roomId = selected?.bridgeRoomId
    if (!roomId) return
    const writesBefore = nativeRecordWrites.current
    try {
      const record = await getActiveHeyHueSceneForRoom(roomId)
      if (nativeRecordWrites.current !== writesBefore) return
      setNativeRecord((prev) => (prev?.roomId === roomId ? { ...record, roomId } : prev))
    } catch (err) {
      console.warn('[overview] refreshing the active HeyHue scene failed', err)
    }
  }

  const handlePauseScene = async () => {
    const bridgeRoomId = selected?.bridgeRoomId
    if (!bridgeRoomId) return
    try {
      if (showNative && nativeIsTicking && selectedNativeRecord?.sceneId) {
        await deactivateHeyHueScene(selectedNativeRecord.sceneId, bridgeRoomId)
        forgetNativeRecordFor(bridgeRoomId)
        return
      }
      if (selectedActiveRealScene) {
        await releaseRoom(bridgeRoomId)
        await recallScene(source, selectedActiveRealScene.id)
        await refreshLightsAndGroupedLights()
        const freshScenes = await getBridgeScenes(source)
        setScenes(freshScenes)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to pause scene.')
    }
  }

  const handleActivateSceneFamily = async (familyId: string, bridgeRoomId: string) => {
    try {
      const family = sceneFamilies.find((f) => f.id === familyId)
      if (!family) {
        setError("That scene couldn't be found anymore -- the scene list was refreshed, please pick it again.")
        setScenes(await getBridgeScenes(source))
        return
      }
      const hasMember = (list: BridgeScene[]) => list.some((s) => family.memberSceneIds.includes(s.id))
      let bridgeScenes = scenes ?? []
      if (!hasMember(bridgeScenes)) {
        bridgeScenes = await getBridgeScenes(source)
        setScenes(bridgeScenes)
        if (!hasMember(bridgeScenes)) {
          setError(`${family.name} has no scene on this bridge yet -- create it here first.`)
          return
        }
      }
      const result = await resolveSceneForTarget(
        source,
        familyId,
        sceneFamilies,
        bridgeScenes,
        { id: bridgeRoomId, rtype: 'room' },
        bridgeRooms ?? [],
        [],
        devices ?? [],
      )
      if (!result) {
        setError(`${family.name} couldn't be found on the bridge anymore -- the scene list was refreshed, please pick it again.`)
        setScenes(await getBridgeScenes(source))
        return
      }
      setSceneFamilies(result.families)
      await releaseRoom(bridgeRoomId)
      await handleActivateScene(result.sceneId)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to activate scene.')
    }
  }

  const handleActivateScene = async (sceneId: string) => {
    try {
      await recallScene(source, sceneId)
      await refreshLightsAndGroupedLights()
      let freshScenes = await getBridgeScenes(source)
      setScenes(freshScenes)
      const isInactive = (list: BridgeScene[]) => (list.find((s) => s.id === sceneId)?.status?.active ?? 'inactive') === 'inactive'
      if (isInactive(freshScenes)) {
        await new Promise((resolve) => setTimeout(resolve, RECALL_RECHECK_DELAY_MS))
        freshScenes = await getBridgeScenes(source)
        setScenes(freshScenes)
        if (isInactive(freshScenes)) {
          const name = freshScenes.find((s) => s.id === sceneId)?.metadata?.name ?? 'The scene'
          setError(`The bridge accepted ${name} but didn't apply it.`)
          return
        }
      }
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to activate scene.')
    }
  }

  const handleApplyHeyHueScene = async (sceneId: string, bridgeRoomId: string) => {
    const scene = heyHueScenes.find((s) => s.id === sceneId)
    const room = bridgeRooms?.find((r) => r.id === bridgeRoomId)
    if (!scene || !room) {
      setError(!scene ? "That scene isn't loaded anymore -- reload the page and try again." : "This room isn't on the bridge anymore.")
      return
    }
    try {
      await releaseRoom(bridgeRoomId)
      const parsed = parseSceneContent(scene.content)
      const [freshPositions, entertainmentServices] = await Promise.all([
        listDevicePositions(),
        getBridgeEntertainmentServices(source).catch(() => []),
      ])
      await applyNativeSceneOnce({
        source,
        sceneId,
        rules: parsed.rules,
        sceneBrightness: parsed.brightness,
        group: room,
        devices: devices ?? [],
        lights: lights ?? [],
        positions: freshPositions,
        entertainmentServices,
        roomHeightM: rooms?.find((r) => r.bridgeRoomId === bridgeRoomId)?.heightM ?? DEFAULT_WALL_HEIGHT_M,
      })
      const appliedAt = Date.now()
      if (parsed.autoDynamic) {
        const bridgeId = await getCurrentBridgeId(source)
        if (!bridgeId) throw new Error(`${scene.name} was applied, but couldn't start animating: no bridge connected.`)
        await activateHeyHueScene(sceneId, bridgeRoomId, bridgeId)
        writeNativeRecord((prev) => (bridgeRoomId === selected?.bridgeRoomId ? { sceneId, mode: 'ticking', appliedAt, roomId: bridgeRoomId } : prev))
      } else {
        await recordOneShotHeyHueScene(sceneId, bridgeRoomId).catch((err: unknown) => console.warn('[overview] one-shot record failed', err))
        writeNativeRecord((prev) => (bridgeRoomId === selected?.bridgeRoomId ? { sceneId, mode: 'oneShot', appliedAt, roomId: bridgeRoomId } : prev))
      }
      await refreshLightsAndGroupedLights()
      setScenes(await getBridgeScenes(source))
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply scene.')
    }
  }

  return {
    heyHueScenes,
    scenePickerBridgeRoomId,
    setScenePickerBridgeRoomId,
    sortedSceneFamilies,
    sortedHeyHueScenes,
    selectedSceneDisplayName,
    selectedScenePausable,
    handlePauseScene,
    handleActivateSceneFamily,
    handleApplyHeyHueScene,
    releaseRoom,
    releaseAllLights,
    refreshNativeRecord,
  }
}
