import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import {
  getBridgeEntertainmentConfigurations,
  getBridgeScenes,
  getV2Resource,
  type BridgeSource,
} from '../lib/bridgeSource'
import {
  createDefaultBand,
  createDefaultModulator,
  createDefaultPlaylist,
  createEmptyDesign,
  fadeModulatableFields,
  getBandModulatableFields,
  MULTI_COLOR_MAX,
  isBandModulatorTargetValid,
  MODULATION_KIND_LABELS,
  PRESET_DESIGNS,
  resolveDesignForChannels,
  STROBE_MODULATABLE_FIELDS,
  WAVE_MODULATABLE_FIELDS,
  BEAT_INTERVALS,
  formatBeatInterval,
  type BeatInterval,
  MODULATOR_SHAPE_LABELS,
  isKindFieldModulated,
  waveFieldRequires,
  GRADIENT_MODULATABLE_FIELDS,
  gradientFieldRequires,
  waveUsesBand,
  type BandSource,
  type ChannelMapping,
  type ColorSource,
  type FrequencyBand,
  type GradientRotationDirection,
  type GradientRotationMode,
  syncGradientBands,
  type LightDesign,
  type LightDesignKind,
  type ModulationKind,
  type ModulatableField,
  type Modulator,
  type ModulatorShape,
  type Playlist,
  type PlaylistStep,
  type TriggerMode,
  type TweenMode,
  gradientDriverLabel,
  gradientUsesMusic,
  withGradientDriver,
  type GradientBand,
  type GradientDriver,
} from '../lib/audioReactive'
import { useBridgeResource } from '../hooks/useBridgeResource'
import { LIGHT_EVENT_DEBOUNCE_MS, touchesEntertainmentConfiguration } from '../hooks/usePowerRefreshTrigger'
import type { StreamEntry } from '../hooks/useEventStream'
import {
  musicSyncEngine,
  type BandEnvelopeUpdate,
  type ChannelLightTarget,
  type ChannelPreviewUpdate,
  type MusicSyncEngineState,
  type TempoUpdate,
} from '../lib/musicSyncEngine'
import { drawBandOverlay, drawFrequencyBars } from '../lib/musicVisualizerCanvas'
import { clampToGridExtent, drawLightTerrain, TERRAIN_SPREAD, type RoomAspectExtents, type TerrainPoint } from '../lib/musicTerrainCanvas'
import { drawWaveRipple } from '../lib/musicRippleCanvas'
import { fetchLightPlacementData, getChannelLightTargets, roomAspectExtents } from '../lib/entertainmentPlacement'
import { createHuephoriaArea, hasLights, isHuephoriaArea, pickHuephoriaArea, streamingConflict, type NewHuephoriaArea } from '../lib/huephoriaArea'
import { startAreaStreaming, stopAreaStreaming } from '../lib/areaStreaming'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'
import { getActiveDesignIds, getLightDesigns, getPlaylist, saveLightDesigns, savePlaylist } from '../api/hueLightDesigns'
import { loadRestGradientLightIds, loadTerrainSettings } from '../lib/storage'
import { rgbToCss, xyToRgb } from '../lib/sceneColor'
import { BandRangeEditor } from './BandRangeEditor'
import { WaveSignalPreview } from './WaveSignalPreview'
import { ChoiceKnob } from './ChoiceKnob'
import { HuephoriaAreaForm } from './HuephoriaAreaForm'
import { ColorPickerDialog } from './ColorPickerDialog'
import { MultiColorPickerDialog } from './MultiColorPickerDialog'
import { CopyButton } from './CopyButton'
import { ModulatorPreview } from './ModulatorPreview'
import { WavePreview, type WaveLightPoint } from './WavePreview'
import { type RgbColor } from './ColorModePicker'
import { Knob } from './Knob'
import { PowerSwitch } from './PowerSwitch'
import { GradientWheelPicker } from './GradientWheelPicker'
import { gradientCss, GRADIENT_STYLES, type GradientStyle } from '../lib/gradientStyles'

const GRADIENT_STYLE_KEYS = Object.keys(GRADIENT_STYLES) as GradientStyle[]

const GRADIENT_ROTATION_MODES: GradientRotationMode[] = ['off', 'timer', 'beat']
const GRADIENT_ROTATION_MODE_LABELS: Record<GradientRotationMode, string> = {
  off: 'Off',
  timer: 'Timer',
  beat: 'Beat sync',
}

const GRADIENT_COLOR_SOURCES = ['fixed', 'drivers'] as const

const GRADIENT_DRIVERS: readonly GradientDriver[] = ['fixed', 'time', 'music']

const GRADIENT_DRIVER_LABELS: Record<GradientDriver, string> = { fixed: 'Fixed', time: 'Time', music: 'Music' }

const GRADIENT_FADE_ENDS = ['back', 'restart'] as const

const GRADIENT_ORIENTATIONS = ['normal', 'reversed'] as const

const GRADIENT_ROTATION_DIRECTIONS: GradientRotationDirection[] = ['forward', 'backward']
const GRADIENT_ROTATION_DIRECTION_LABELS: Record<GradientRotationDirection, string> = {
  forward: 'Forward',
  backward: 'Backward',
}

function formatSignedPercent(v: number): string {
  const percent = Math.round(v * 100)
  return `${percent > 0 ? '+' : ''}${percent}%`
}

const TWEEN_LABELS: Record<TweenMode, string> = { in: 'Tween in', out: 'Tween out', 'in-out': 'Tween in & out', none: 'No tween' }


async function fetchGradientCapableLights(source: BridgeSource): Promise<Map<string, number>> {
  const raw = (await getV2Resource(source, 'light')) as { id: string; gradient?: { points_capable?: number } }[]
  const result = new Map<string, number>()
  for (const light of raw) {
    const capable = light.gradient?.points_capable ?? 0
    if (capable > 1) result.set(light.id, capable)
  }
  return result
}

function randomStepId(): string {
  return `step-${Math.random().toString(36).slice(2, 9)}`
}

function channelKey(channels: ChannelLightTarget[]): string {
  return channels.map((c) => `${c.channelId}:${c.lightId ?? ''}`).join(',')
}

function channelDisplayName(
  c: ChannelLightTarget,
  lightNameById: Map<string, string>,
  channelCountByLightId?: Map<string, number>,
): string {
  if (c.lightIds.length > 1) return c.lightIds.map((id) => lightNameById.get(id) ?? id).join(' + ')
  const baseName = lightNameById.get(c.lightId ?? '') ?? `channel ${c.channelId}`
  return c.lightId && (channelCountByLightId?.get(c.lightId) ?? 0) > 1 ? `${baseName} (ch. ${c.channelId})` : baseName
}

function unclaimedChannelIds(designs: LightDesign[], allChannelIds: number[]): number[] {
  const claimed = new Set(designs.flatMap((d) => d.channelIds))
  return allChannelIds.filter((id) => !claimed.has(id))
}

function withClaimedChannels(design: LightDesign, channelIds: number[], channelTargets: ChannelLightTarget[]): LightDesign {
  if (design.kind !== 'audio') return { ...design, channelIds }
  const lightIdByChannelId = new Map(channelTargets.map((c) => [c.channelId, c.lightId]))
  const existingByChannelId = new Map(design.channelMappings.map((m) => [m.channelId, m]))
  return {
    ...design,
    channelIds,
    channelMappings: channelIds.map((channelId) => {
      const existing = existingByChannelId.get(channelId)
      if (existing) return existing
      return {
        channelId,
        lightId: lightIdByChannelId.get(channelId) ?? null,
        bandIds: design.bands[0] ? [design.bands[0].id] : [],
        sensitivity: 1,
        softness: 0,
      }
    }),
  }
}

function listeningBands(design: LightDesign): (FrequencyBand & { color?: RgbColor })[] {
  if (design.kind === 'audio') return design.bands
  if (design.kind === 'wave') return waveUsesBand(design) ? [design.band] : []
  if (design.kind !== 'gradient' || !design.bandReactive) return []
  return design.bands.flatMap((band, i) => (band.driver === 'music' ? [{ ...band, label: gradientDriverLabel(i), color: design.colors[i] }] : []))
}

const KIND_LABELS: Record<LightDesignKind, string> = {
  audio: 'Audio-reactive',
  static: 'Fixed color',
  fade: 'Color fade',
  strobe: 'Strobe',
  wave: 'Traveling wave',
  gradient: 'Gradient',
}

const KIND_HINTS: Record<LightDesignKind, string> = {
  audio: 'Reacts live to the music -- frequency bands, tweens, trigger modes.',
  static: 'A single fixed color, no audio reactivity at all.',
  fade: 'Continuously fades between two colors over time, optionally looping.',
  strobe: 'Flashes a color rapidly in short bursts, with a cooldown between them. ⚠️ Can trigger photosensitive seizures.',
  wave: 'A wave of color sweeping across your claimed lights -- from a steady pulse, or driven by a frequency band of the music.',
  gradient: "Drives a gradient-capable light's own segments in a tiled pattern of 2 colors -- only lights with that capability can use this.",
}

const PRESET_HINTS: Record<string, string> = {
  'vu-meter': 'Classic equalizer bars -- frequency bands spread evenly across your claimed lights.',
  'beat-pulse': 'One wide low-frequency band that flashes white on every detected beat.',
  'spectrum-sweep': 'Several narrow bands spread left-to-right across your claimed lights, by position.',
}

export function HuephoriaView({
  source,
  focusRequest,
  onFocusHandled,
  onRequestEntertainment,
  streamEntries,
}: {
  source: BridgeSource
  focusRequest?: { configId: string; nonce: number } | null
  onFocusHandled?: () => void
  onRequestEntertainment: () => void
  streamEntries?: StreamEntry[]
}) {
  const { data: configsData, refetch: refetchConfigs } = useBridgeResource(source, getBridgeEntertainmentConfigurations)
  const configs = useMemo(() => configsData ?? [], [configsData])

  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastProcessedStreamEntryIdRef = useRef(-1)
  const refetchConfigsRef = useRef(refetchConfigs)
  useEffect(() => {
    refetchConfigsRef.current = refetchConfigs
  })
  useEffect(() => {
    const entries = streamEntries ?? []
    const newEntries = entries.filter((entry) => entry.id > lastProcessedStreamEntryIdRef.current)
    if (newEntries.length === 0) return
    lastProcessedStreamEntryIdRef.current = newEntries[newEntries.length - 1].id
    if (!newEntries.some((entry) => touchesEntertainmentConfiguration(entry.raw))) return
    if (settleTimerRef.current) clearTimeout(settleTimerRef.current)
    settleTimerRef.current = setTimeout(() => {
      settleTimerRef.current = null
      refetchConfigsRef.current()
    }, LIGHT_EVENT_DEBOUNCE_MS)
  }, [streamEntries])

  const areas = useMemo(() => configs.filter((c) => isHuephoriaArea(c) && hasLights(c)), [configs])
  const [chosenConfigId, setChosenConfigId] = useState<string | null>(null)
  const awaitedConfigIdRef = useRef<string | null>(null)
  const chooseArea = (configId: string) => {
    awaitedConfigIdRef.current = configId
    setChosenConfigId(configId)
  }
  useEffect(() => {
    if (!focusRequest) return
    chooseArea(focusRequest.configId)
    onFocusHandled?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only re-run on a genuinely new request (nonce), not every time onFocusHandled happens to change identity
  }, [focusRequest?.nonce])
  useEffect(() => {
    if (!configsData) return
    if (configs.some((c) => c.id === chosenConfigId)) {
      awaitedConfigIdRef.current = null
      return
    }
    if (awaitedConfigIdRef.current) return
    const { capturing, activeConfigId } = musicSyncEngine.getState()
    // oxlint-disable-next-line react/set-state-in-effect -- falls back to another area when none is chosen yet or the chosen one is gone
    setChosenConfigId(pickHuephoriaArea(areas, capturing ? activeConfigId : null)?.id ?? null)
  }, [configsData, configs, areas, chosenConfigId])
  const config = configs.find((c) => c.id === chosenConfigId)
  const withoutAudio = config?.configuration_type === 'other'
  const conflict = config && streamingConflict(config, configs)

  const noAreaYet = configsData !== null && areas.length === 0 && chosenConfigId === null
  const capturePendingForRef = useRef<string | null>(null)
  const handleCreateArea = async (area: NewHuephoriaArea) => {
    const configId = await createHuephoriaArea(source, area)
    if (area.type === 'music') capturePendingForRef.current = configId
    chooseArea(configId)
    refetchConfigs()
  }

  const { data: placementData } = useBridgeResource(source, fetchLightPlacementData)
  const { data: scenes } = useBridgeResource(source, getBridgeScenes)
  const [gradientCapableLights, setGradientCapableLights] = useState<Map<string, number>>(new Map())
  useEffect(() => {
    let cancelled = false
    void fetchGradientCapableLights(source).then((m) => {
      if (!cancelled) setGradientCapableLights(m)
    })
    return () => {
      cancelled = true
    }
  }, [source])

  const channelTargets = useMemo(
    () => (config ? getChannelLightTargets(config, placementData?.entertainmentServiceIdByLightId) : []),
    [config, placementData],
  )
  const sortedChannelTargets = useMemo(
    () => [...channelTargets].sort((a, b) => (a.position?.x ?? 0) - (b.position?.x ?? 0)),
    [channelTargets],
  )
  const lightNameById = useMemo(
    () => new Map((placementData?.lights ?? []).map((l) => [l.id, l.name])),
    [placementData],
  )
  const commonRoomAspect = useMemo(() => {
    if (!placementData) return undefined
    const deviceIds = [...new Set(sortedChannelTargets.flatMap((c) => c.lightIds))]
      .map((lightId) => placementData.deviceIdByLightId.get(lightId))
      .filter((id): id is string => Boolean(id))
    if (deviceIds.length === 0) return undefined
    const bridgeRoomIds = deviceIds.map(
      (deviceId) => placementData.rooms.find((r) => (r.children ?? []).some((c) => c.rid === deviceId))?.id,
    )
    const [firstRoomId] = bridgeRoomIds
    if (!firstRoomId || bridgeRoomIds.some((id) => id !== firstRoomId)) return undefined
    const room = placementData.heyHueRooms.find((r) => r.bridgeRoomId === firstRoomId)
    return room ? roomAspectExtents(room.lengthM, room.widthM) : undefined
  }, [placementData, sortedChannelTargets])

  const terrainRoomAspect = useMemo<RoomAspectExtents | undefined>(
    () => (commonRoomAspect ? { xExtent: commonRoomAspect.xExtent * TERRAIN_SPREAD, zExtent: commonRoomAspect.zExtent * TERRAIN_SPREAD } : undefined),
    [commonRoomAspect],
  )
  const waveLights = useMemo(
    () =>
      sortedChannelTargets
        .filter((c): c is typeof c & { position: { x: number; y: number; z: number } } => Boolean(c.position))
        .map((c) => ({ id: `${c.channelId}`, name: channelDisplayName(c, lightNameById), x: c.position.x, z: c.position.z })),
    [sortedChannelTargets, lightNameById],
  )
  const scenesById = useMemo(() => new Map((scenes ?? []).map((s) => [s.id, s])), [scenes])
  const targetsKey = channelKey(channelTargets)

  const [designs, setDesignsState] = useState<LightDesign[]>([])
  const [designsLoaded, setDesignsLoaded] = useState(false)
  const [editingDesignId, setEditingDesignId] = useState<string | null>(null)
  const [playlist, setPlaylistState] = useState<Playlist>(createDefaultPlaylist())
  const [tab, setTab] = useState<'design' | 'addRack' | 'playlist'>('design')
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null)

  useEffect(() => {
    if (!config) return
    musicSyncEngine.setSource(source)
    musicSyncEngine.setTarget(config.id, channelTargets)
    if (capturePendingForRef.current === config.id) {
      capturePendingForRef.current = null
      if (navigator.userActivation?.isActive) void musicSyncEngine.start()
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- intentionally keyed on config.id/targetsKey (stable primitives), not config/channelTargets themselves
  }, [source, config?.id, targetsKey])

  useEffect(() => {
    if (!config) return
    const configId = config.id
    let cancelled = false
    setDesignsLoaded(false)
    void (async () => {
      try {
        const rawDesigns = await getLightDesigns(configId)
        const rawActive = await getActiveDesignIds(configId)
        const rawPlaylist = await getPlaylist(configId)
        if (cancelled) return
        const resynced =
          rawDesigns.length > 0
            ? rawDesigns.map((d) => resolveDesignForChannels(d, sortedChannelTargets.map((c) => ({ channelId: c.channelId, lightId: c.lightId }))))
            : [
                withoutAudio
                  ? withClaimedChannels(createEmptyDesign('fade', 'Color fade'), sortedChannelTargets.map((c) => c.channelId), sortedChannelTargets)
                  : PRESET_DESIGNS[0].build(sortedChannelTargets.map((c) => ({ channelId: c.channelId, lightId: c.lightId }))),
              ]
        if (rawDesigns.length === 0 && withoutAudio) void saveLightDesigns(configId, resynced)
        setDesignsState(resynced)
        musicSyncEngine.setDesigns(configId, resynced)
        const restoredActive = rawActive.filter((id) => resynced.some((d) => d.id === id))
        musicSyncEngine.setActiveDesignIds(configId, rawDesigns.length > 0 ? restoredActive : resynced.map((d) => d.id))
        setEditingDesignId(null)
        setPlaylistState(
          rawPlaylist
            ? { ...createDefaultPlaylist(), ...rawPlaylist, advance: { ...createDefaultPlaylist().advance, ...rawPlaylist.advance } }
            : createDefaultPlaylist(),
        )
      } catch (err) {
        console.error('Failed to load designs:', err)
      } finally {
        if (!cancelled) setDesignsLoaded(true)
      }
    })()
    return () => {
      cancelled = true
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- intentionally keyed on config.id/targetsKey (stable primitives), not config/sortedChannelTargets themselves, which get fresh identities on every unrelated refetch of the surrounding area list
  }, [config?.id, targetsKey])

  useEffect(() => {
    musicSyncEngine.setEditorPreviewMode(true)
    return () => musicSyncEngine.setEditorPreviewMode(false)
  }, [])

  useEffect(() => {
    if (!config) return
    musicSyncEngine.setPlaylist(config.id, playlist)
  }, [config, playlist])

  const updateDesigns = (next: LightDesign[]) => {
    setDesignsState(next)
    if (!config) return
    void saveLightDesigns(config.id, next)
    musicSyncEngine.setDesigns(config.id, next)
  }
  const updateDesign = (id: string, updater: (d: LightDesign) => LightDesign) => {
    updateDesigns(designs.map((d) => (d.id === id ? updater(d) : d)))
  }
  const updatePlaylist = (next: Playlist) => {
    setPlaylistState(next)
    if (config) void savePlaylist(config.id, next)
  }

  const [engineState, setEngineState] = useState<MusicSyncEngineState>(() => musicSyncEngine.getState())
  useEffect(() => musicSyncEngine.subscribe(setEngineState), [])

  const previewsByItself = withoutAudio && source.kind === 'local'
  useEffect(() => {
    if (!previewsByItself || !designsLoaded || engineState.capturing || engineState.activeConfigId !== config?.id) return
    musicSyncEngine.startWithoutAudio()
  }, [previewsByItself, designsLoaded, engineState.capturing, engineState.activeConfigId, config?.id])
  useEffect(
    () => () => {
      if (musicSyncEngine.isIdlePreview()) musicSyncEngine.stop()
    },
    [],
  )

  const handleToggleStreaming = async (nextOn: boolean) => {
    if (!config) return
    if (nextOn) await startAreaStreaming(source, config, channelTargets)
    else await stopAreaStreaming(source, config)
    refetchConfigs()
  }

  const [playlistProgress, setPlaylistProgress] = useState(0)
  useEffect(() => musicSyncEngine.onPlaylistProgress((progress) => setPlaylistProgress(progress)), [])
  useEffect(() => {
    if (!engineState.capturing) setPlaylistProgress(0)
  }, [engineState.capturing])
  const targetingOther = engineState.capturing && engineState.activeConfigId !== null && engineState.activeConfigId !== config?.id
  const activeDesignIdSet = useMemo(() => new Set(engineState.activeDesignIds), [engineState.activeDesignIds])
  const hasActiveDesign = activeDesignIdSet.size > 0

  const hasActiveAudioRack = designs.some(
    (d) =>
      activeDesignIdSet.has(d.id) &&
      (d.kind === 'audio' || (d.kind === 'wave' && waveUsesBand(d)) || (d.kind === 'gradient' && gradientUsesMusic(d))),
  )
  const handleToggleCapture = () => {
    if (engineState.capturing) musicSyncEngine.stop()
    else if (withoutAudio) musicSyncEngine.startWithoutAudio()
    else void musicSyncEngine.start()
  }

  const toggleActive = (designId: string, nextOn: boolean) => {
    if (!config) return
    if (engineState.playlistRunning && engineState.playlistStepIndex !== null) {
      const stepIndex = engineState.playlistStepIndex
      const step = playlist.steps[stepIndex]
      if (!step) return
      const nextDesignIds = nextOn ? [...step.designIds, designId] : step.designIds.filter((id) => id !== designId)
      updatePlaylist({ ...playlist, steps: playlist.steps.map((s, i) => (i === stepIndex ? { ...s, designIds: nextDesignIds } : s)) })
      musicSyncEngine.setActiveDesignIds(config.id, nextDesignIds)
      return
    }
    const next = nextOn
      ? [...engineState.activeDesignIds, designId]
      : engineState.activeDesignIds.filter((id) => id !== designId)
    musicSyncEngine.setActiveDesignIds(config.id, next)
  }

  const claimedBy = useMemo(() => {
    const result = new Map<number, LightDesign[]>()
    for (const d of designs) {
      for (const channelId of d.channelIds) {
        const existing = result.get(channelId)
        if (existing) existing.push(d)
        else result.set(channelId, [d])
      }
    }
    return result
  }, [designs])

  const canvasRef = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    return musicSyncEngine.onFrame((data, nyquist) => {
      const canvas = canvasRef.current
      const ctx = canvas?.getContext('2d')
      if (!canvas || !ctx) return
      drawFrequencyBars(ctx, data, nyquist, canvas.width, canvas.height)
      const overlayBands = designs
        .filter((d) => activeDesignIdSet.has(d.id))
        .flatMap((d) => listeningBands(d).map((band) => ({ ...band, id: `${d.id}:${band.id}`, color: band.color ?? musicSyncEngine.getResolvedBandColor(d.id, band.id) })))
      const colors = new Map(overlayBands.map((b) => [b.id, b.color ?? (b.colorSource.kind === 'fixed' ? b.colorSource.color : { r: 255, g: 255, b: 255 })]))
      drawBandOverlay(ctx, overlayBands, colors, canvas.width, canvas.height)
    })
  }, [designs, activeDesignIdSet])

  const terrainCanvasRef = useRef<HTMLCanvasElement>(null)
  const [channelColors, setChannelColors] = useState<ChannelPreviewUpdate[]>([])
  const [terrainSettings] = useState(loadTerrainSettings)
  useEffect(() => {
    return musicSyncEngine.onChannelPreview((updates) => {
      setChannelColors(updates)
      const canvas = terrainCanvasRef.current
      const ctx = canvas?.getContext('2d')
      if (!canvas || !ctx) return
      const points: TerrainPoint[] = []
      for (const u of updates) {
        const target = sortedChannelTargets.find((c) => c.channelId === u.channelId)
        const owners = claimedBy.get(u.channelId) ?? []
        if (!target?.position || !owners.some((d) => activeDesignIdSet.has(d.id))) continue
        points.push({
          x: clampToGridExtent(target.position.x * TERRAIN_SPREAD),
          z: clampToGridExtent(target.position.z * TERRAIN_SPREAD),
          r: u.r,
          g: u.g,
          b: u.b,
          brightness: Math.max(...(u.gradient?.colors ?? [u]).flatMap((c) => [c.r, c.g, c.b])) / 255,
          gradient: u.gradient,
        })
      }
      drawLightTerrain(ctx, points, canvas.width, canvas.height, terrainSettings, terrainRoomAspect)
    })
  }, [sortedChannelTargets, claimedBy, activeDesignIdSet, terrainSettings, terrainRoomAspect])
  const channelColorByChannelId = new Map(channelColors.map((c) => [c.channelId, c]))

  const [spatialVizMode, setSpatialVizMode] = useState<'terrain' | 'ripple'>('terrain')
  const rippleCanvasRef = useRef<HTMLCanvasElement>(null)
  const [rippleMarkers, setRippleMarkers] = useState<{ channelId: number; name: string; x: number; y: number }[]>([])
  useEffect(() => {
    if (spatialVizMode !== 'ripple') return
    const realTargets = sortedChannelTargets.filter(
      (c) => c.position && (claimedBy.get(c.channelId) ?? []).some((d) => activeDesignIdSet.has(d.id)),
    )
    const realPoints = realTargets.map((c) => ({ x: c.position!.x, z: c.position!.z }))
    return musicSyncEngine.onRipple((points) => {
      const canvas = rippleCanvasRef.current
      const ctx = canvas?.getContext('2d')
      if (!canvas || !ctx) return
      const markerPositions = drawWaveRipple(ctx, points, realPoints, canvas.width, canvas.height, false, commonRoomAspect)
      if (markerPositions.length !== realTargets.length) {
        setRippleMarkers([])
        return
      }
      const scaleX = canvas.clientWidth / canvas.width
      const scaleY = canvas.clientHeight / canvas.height
      setRippleMarkers(
        realTargets.map((target, i) => ({
          channelId: target.channelId,
          name: channelDisplayName(target, lightNameById),
          x: markerPositions[i].x * scaleX,
          y: markerPositions[i].y * scaleY,
        })),
      )
    })
  }, [spatialVizMode, sortedChannelTargets, claimedBy, activeDesignIdSet, commonRoomAspect, lightNameById])

  const [bandEnvelopes, setBandEnvelopes] = useState<BandEnvelopeUpdate[]>([])
  useEffect(() => musicSyncEngine.onBandEnvelope(setBandEnvelopes), [])

  const areaGradientLights = useMemo(() => {
    if (!config) return new Map<string, number>()
    const channelCountByLightId = new Map<string, number>()
    for (const { lightId } of channelTargets) {
      if (lightId) channelCountByLightId.set(lightId, (channelCountByLightId.get(lightId) ?? 0) + 1)
    }
    const restGradientLightIds = new Set(loadRestGradientLightIds(config.id))
    const result = new Map<string, number>()
    for (const { lightId } of channelTargets) {
      if (!lightId) continue
      if ((channelCountByLightId.get(lightId) ?? 0) > 1) continue
      if (!restGradientLightIds.has(lightId)) continue
      const capable = gradientCapableLights.get(lightId)
      if (capable) result.set(lightId, capable)
    }
    return result
  }, [config, channelTargets, gradientCapableLights])
  const restGradientLightIdSet = useMemo(() => new Set(areaGradientLights.keys()), [areaGradientLights])
  useEffect(() => {
    if (!config) return
    musicSyncEngine.setGradientTargets(config.id, areaGradientLights)
  }, [config, areaGradientLights])

  if (noAreaYet) {
    return (
      <div>
        <div className="box-tabs">
          <button type="button" className="active">
            Area
          </button>
        </div>
        <div className="content-box">
          <HuephoriaAreaForm placementData={placementData} onCreate={handleCreateArea} />
        </div>
      </div>
    )
  }
  if (!config) {
    return <p className="field-hint">Loading…</p>
  }

  const editingDesign = designs.find((d) => d.id === editingDesignId) ?? null

  const addDesign = (kind: LightDesignKind) => {
    const eligible = kind === 'gradient' ? channelTargets.filter((c) => c.lightId && restGradientLightIdSet.has(c.lightId)) : channelTargets
    const claim = unclaimedChannelIds(designs, eligible.map((c) => c.channelId))
    const base = createEmptyDesign(kind, `Design ${designs.length + 1}`)
    const design = withClaimedChannels(base, claim, channelTargets)
    updateDesigns([...designs, design])
    setEditingDesignId(design.id)
    musicSyncEngine.setActiveDesignIds(config.id, [...engineState.activeDesignIds, design.id])
    setTab('design')
  }

  const addDesignFromPreset = (presetId: string) => {
    const preset = PRESET_DESIGNS.find((p) => p.id === presetId)
    if (!preset) return
    const claim = unclaimedChannelIds(designs, channelTargets.map((c) => c.channelId))
    const claimedTargets = channelTargets.filter((c) => claim.includes(c.channelId))
    const design = preset.build(claimedTargets.map((c) => ({ channelId: c.channelId, lightId: c.lightId })))
    updateDesigns([...designs, design])
    setEditingDesignId(design.id)
    musicSyncEngine.setActiveDesignIds(config.id, [...engineState.activeDesignIds, design.id])
    setTab('design')
  }

  const duplicateDesign = (id: string) => {
    const source2 = designs.find((d) => d.id === id)
    if (!source2) return
    const copy: LightDesign = { ...source2, id: `design-${Math.random().toString(36).slice(2, 9)}`, name: `${source2.name} copy` }
    updateDesigns([...designs, copy])
    setEditingDesignId(copy.id)
  }

  const deleteTargetDesign = designs.find((d) => d.id === deleteTargetId) ?? null

  const confirmDeleteDesign = async () => {
    const id = deleteTargetDesign?.id
    if (!id || !config) return
    const next = designs.filter((d) => d.id !== id)
    updateDesigns(next)
    if (editingDesignId === id) setEditingDesignId(next[0]?.id ?? null)
    musicSyncEngine.setActiveDesignIds(config.id, engineState.activeDesignIds.filter((activeId) => activeId !== id))
  }

  return (
    <div>
      <div className="box-tabs">
        <button type="button" className={tab === 'design' ? 'active' : undefined} onClick={() => setTab('design')}>
          Design
        </button>
        <button
          type="button"
          className={tab === 'addRack' ? 'active' : undefined}
          onClick={() => {
            if (tab !== 'addRack') setTab('addRack')
          }}
        >
          Add Rack
        </button>
        <button
          type="button"
          className={tab === 'playlist' ? 'active' : undefined}
          onClick={() => {
            if (tab !== 'playlist') setTab('playlist')
          }}
        >
          Playlist
        </button>
      </div>

      <div className="content-box">
        {tab === 'addRack' ? (
          <AddRackPanel onPickKind={addDesign} onPickPreset={addDesignFromPreset} />
        ) : tab === 'playlist' ? (
          <PlaylistEditor
            playlist={playlist}
            designs={designs}
            onChange={updatePlaylist}
            running={engineState.playlistRunning}
            currentStepIndex={engineState.playlistStepIndex}
            currentStepProgress={playlistProgress}
            onToggleRunning={() => musicSyncEngine.setPlaylistRunning(config.id, !engineState.playlistRunning)}
            onNext={() => musicSyncEngine.advancePlaylist(config.id)}
            currentActiveDesignIds={engineState.activeDesignIds}
          />
        ) : (
        <div className="light-designer-designs-row">
        <fieldset className={`field${engineState.withoutAudio ? ' light-designer-no-sound' : ''}`}>
          <legend>Visualizations</legend>
          <div className="huephoria-area-controls">
            {areas.length > 1 ? (
              <label className="checkbox-row">
                Area
                <select name="huephoria-area" value={config.id} onChange={(e) => chooseArea(e.target.value)}>
                  {(areas.some((a) => a.id === config.id) ? areas : [config, ...areas]).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.metadata?.name ?? a.id}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span>{config.metadata?.name ?? config.id}</span>
            )}
            <label className="checkbox-row">
              <PowerSwitch
                on={config.status === 'active'}
                onToggle={handleToggleStreaming}
                disabled={targetingOther || conflict !== undefined || (source.kind !== 'local' && config.status !== 'active')}
                title={source.kind === 'local' ? conflict : "Remote mode can't stream -- switch to Local mode."}
              />
              Stream to lights
            </label>
            {!targetingOther && !previewsByItself && (
              <button type="button" onClick={handleToggleCapture}>
                {withoutAudio
                  ? engineState.capturing
                    ? 'Stop racks'
                    : 'Start racks'
                  : engineState.capturing
                    ? 'Stop capture'
                    : 'Start capture'}
              </button>
            )}
          </div>
          {engineState.error && <p className="entry-notice">{engineState.error}</p>}
          {withoutAudio && hasActiveAudioRack && (
            <p className="entry-notice entry-notice-neutral">
              This area has no sound, so racks can't react to music here. Use an area of type "Music" for that.
            </p>
          )}
          {targetingOther ? (
            <p className="entry-notice entry-notice-neutral">
              A different entertainment area is running. Stop it on{' '}
              <button type="button" className="link-button" onClick={onRequestEntertainment}>
                Entertainment
              </button>{' '}
              first.
            </p>
          ) : !engineState.capturing ? (
            !withoutAudio && (
              <p className="field-hint">
                Start a capture and pick the browser tab that plays your music, with "Share tab audio" turned on.
              </p>
            )
          ) : (
            <>
            <div className="light-designer-viz-row">
            {!engineState.withoutAudio && (
              <div className="light-designer-viz-col grow">
                <canvas ref={canvasRef} width={900} height={200} className="music-visualizer-canvas" />
                <p className="light-designer-viz-caption">Spectrum</p>
              </div>
            )}
            {hasActiveDesign && (
              <div className="light-designer-viz-col fixed">
                {spatialVizMode === 'terrain' ? (
                  <canvas ref={terrainCanvasRef} width={450} height={250} className="music-terrain-canvas" />
                ) : (
                  <div className="music-terrain-canvas-wrap">
                    <canvas ref={rippleCanvasRef} width={450} height={250} className="music-terrain-canvas" />
                    {rippleMarkers.map((m) => (
                      <span
                        key={m.channelId}
                        className="music-terrain-marker-hotspot"
                        style={{ left: m.x, top: m.y }}
                        title={m.name}
                        aria-label={m.name}
                      />
                    ))}
                  </div>
                )}
                <p className="light-designer-viz-caption">
                  Spatial map
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => setSpatialVizMode((m) => (m === 'terrain' ? 'ripple' : 'terrain'))}
                    title="Terrain shows each light's own measured brightness as a colored peak. Ripple instead shows a Wave-enabled design's traveling front across the whole floor, including the empty space between lights."
                  >
                    ({spatialVizMode === 'terrain' ? 'show ripple' : 'show terrain'})
                  </button>
                </p>
              </div>
            )}
            {hasActiveDesign && sortedChannelTargets.length > 0 && (
              <div className="light-designer-viz-col content-fit">
                <div className="entertainment-debug-swatches">
                  {sortedChannelTargets
                    .filter((c) => (claimedBy.get(c.channelId) ?? []).some((d) => activeDesignIdSet.has(d.id)))
                    .map((c) => {
                      const preview = channelColorByChannelId.get(c.channelId)
                      return (
                        <div key={c.channelId} className="entertainment-debug-swatch-row">
                          <span
                            className="entertainment-debug-swatch"
                            style={{
                              background: preview
                                ? gradientCss((preview.gradient?.colors ?? [preview]).map((rgb) => rgbToCss([rgb.r, rgb.g, rgb.b])), preview.gradient?.smooth ?? true)
                                : '#000',
                            }}
                          />
                          {channelDisplayName(c, lightNameById)}
                        </div>
                      )
                    })}
                </div>
                <p className="light-designer-viz-caption">Lights</p>
              </div>
            )}
          </div>

          <div className="light-designer-viz-row">
            {hasActiveDesign && bandEnvelopes.length > 0 && (
              <div className="light-designer-viz-col meter">
                <div className="band-envelope-meters">
                  {bandEnvelopes.map((b) => {
                    const color = b.color ?? musicSyncEngine.getResolvedBandColor(b.designId, b.bandId) ?? { r: 160, g: 160, b: 160 }
                    const isAudioBand = designs.some((d) => d.id === b.designId && listeningBands(d).some((band) => band.id === b.bandId))
                    const rackFilterActive = editingDesignId !== null
                    const belongsToSelectedRack = b.designId === editingDesignId
                    return (
                      <div
                        key={`${b.designId}:${b.bandId}`}
                        className={`band-envelope-meter${rackFilterActive ? (belongsToSelectedRack ? ' highlighted' : ' dimmed') : ''}`}
                      >

                        <div className="band-envelope-bars">
                          {isAudioBand && (
                            <div className="band-envelope-bar-track" title="Pure -- this band's raw measured energy, unmodified by trigger mode/auto-range/attack/release/sharpness">
                              <div
                                className="band-envelope-bar-fill"
                                style={{ height: `${Math.round(Math.max(0, Math.min(1, b.pure)) * 100)}%`, background: '#9090a0' }}
                              />
                            </div>
                          )}
                          <div
                            className="band-envelope-bar-track"
                            title={
                              isAudioBand
                                ? 'With your trigger mode/auto-range/attack/release/tween/sharpness applied -- the actual value driving channels'
                                : 'This design\'s current output level'
                            }
                          >
                            <div
                              className="band-envelope-bar-fill"
                              style={{
                                height: `${Math.round(Math.max(0, Math.min(1, b.modified)) * 100)}%`,
                                background: `rgb(${color.r}, ${color.g}, ${color.b})`,
                              }}
                            />
                          </div>
                        </div>
                        {b.label}
                      </div>
                    )
                  })}
                </div>
                <p className="light-designer-viz-caption">Output meter</p>
              </div>
            )}
            {!engineState.withoutAudio && (
              <div className="light-designer-viz-col content-fit">
                <div className="light-designer-beat-box">
                  <BeatMeter withBar />
                </div>
                <p className="light-designer-viz-caption">Beat</p>
              </div>
            )}
          </div>
          </>
          )}
        </fieldset>

        <fieldset className="field">
          <legend>Racks</legend>

          <div className="entry-list">
          {designs.map((d) => (
            <div
              key={d.id}
              className={`entry-item selectable design-row-grid${editingDesignId === d.id ? ' selected' : ''}`}
              role="button"
              tabIndex={0}
              onClick={() => setEditingDesignId((prev) => (prev === d.id ? null : d.id))}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') setEditingDesignId((prev) => (prev === d.id ? null : d.id))
              }}
            >
              <span className="design-row-switch">
                <PowerSwitch on={activeDesignIdSet.has(d.id)} onToggle={async (nextOn) => toggleActive(d.id, nextOn)} />
              </span>
              <span className="design-row-label">
                {d.name}
                <span className="entry-label-type"> ({KIND_LABELS[d.kind]})</span>
              </span>
              <span className="design-row-count field-hint">
                {d.channelIds.length} light{d.channelIds.length === 1 ? '' : 's'}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  duplicateDesign(d.id)
                }}
              >
                Duplicate
              </button>
              <button
                type="button"
                className="button-danger design-row-remove"
                onClick={(e) => {
                  e.stopPropagation()
                  setDeleteTargetId(d.id)
                }}
              >
                Remove
              </button>
            </div>
          ))}
          {!designsLoaded && <p className="field-hint">Loading designs…</p>}
          {designsLoaded && designs.length === 0 && <p className="entry-notice entry-notice-neutral">No racks yet. Add one to get started.</p>}
          </div>
        </fieldset>
        </div>
        )}
      </div>

      {tab === 'design' && editingDesign && (
        <DesignEditor
          key={editingDesign.id}
          design={editingDesign}
          allChannelTargets={sortedChannelTargets}
          claimedBy={claimedBy}
          activeDesignIdSet={activeDesignIdSet}
          scenes={scenes ?? []}
          scenesById={scenesById}
          lightNameById={lightNameById}
          commonRoomAspect={commonRoomAspect}
          waveLights={waveLights}
          restGradientLightIds={restGradientLightIdSet}
          onChange={(next) => updateDesign(editingDesign.id, () => next)}
        />
      )}

      <ConfirmDeleteDesignDialog
        open={deleteTargetId !== null}
        name={deleteTargetDesign?.name ?? ''}
        onCancel={() => setDeleteTargetId(null)}
        onConfirm={confirmDeleteDesign}
      />

      {tab === 'design' && areaGradientLights.size > 0 && (
        <details className="field">
          <summary>Gradient wave (experimental)</summary>
          <p className="field-hint">
            Drives the segments of{' '}
            {[...areaGradientLights.keys()].map((id) => lightNameById.get(id) ?? id).join(', ')} from
            whichever active design drives them with a wave, over the regular (slower, steppier)
            gradient PUT, since the live entertainment stream can't address individual segments. Needs
            either a standalone Wave design, or another design's own Wave enabled above. Driven here
            because each is set to "Via REST gradient" on the Areas tab's own light picker -- pick
            "Via Streaming API" there instead for a light you'd rather split into 2 live DTLS zones
            (faster, but capped at 2 and not user-controlled), or "No segmentation" to turn this off
            for it.
          </p>
        </details>
      )}

      {engineState.gradientPushes.length > 0 && (
        <details className="field">
          <summary>Gradient wave debug</summary>
          {engineState.gradientPushes.map((g) => (
            <div key={g.lightId} className="field-hint">
              <strong>{lightNameById.get(g.lightId) ?? g.lightId}</strong>
              {g.lastError ? (
                <span className="entry-notice"> -- send failing: {g.lastError}</span>
              ) : (
                ` -- last sent ${Math.max(0, Math.round((Date.now() - g.sentAt) / 1000))}s ago`
              )}
              <div className="entertainment-debug-columns">
                <div className="raw-json-wrap">
                  <CopyButton getText={() => JSON.stringify(g.points, null, 2)} />
                  <pre className="group-entry-raw">{JSON.stringify(g.points, null, 2)}</pre>
                </div>
                <div className="entertainment-debug-swatch-row">
                  {g.points.map((p, i) => (
                    <span
                      key={i}
                      className="entertainment-debug-swatch"
                      style={{ backgroundColor: rgbToCss(xyToRgb(p.x, p.y)) }}
                    />
                  ))}
                </div>
              </div>
            </div>
          ))}
        </details>
      )}
    </div>
  )
}

function AddRackPanel({
  onPickKind,
  onPickPreset,
}: {
  onPickKind: (kind: LightDesignKind) => void
  onPickPreset: (presetId: string) => void
}) {
  return (
    <div className="add-light-menu">
      {PRESET_DESIGNS.map((preset) => (
        <button key={preset.id} type="button" className="add-light-option" onClick={() => onPickPreset(preset.id)}>
          <span className="add-light-option-title">{preset.name}</span>
          <span className="add-light-option-hint">{PRESET_HINTS[preset.id]}</span>
        </button>
      ))}
      <button type="button" className="add-light-option" onClick={() => onPickKind('audio')}>
        <span className="add-light-option-title">Custom</span>
        <span className="add-light-option-hint">{KIND_HINTS.audio}</span>
      </button>
      {(Object.keys(KIND_LABELS) as LightDesignKind[])
        .filter((kind) => kind !== 'audio')
        .map((kind) => (
          <button key={kind} type="button" className="add-light-option" onClick={() => onPickKind(kind)}>
            <span className="add-light-option-title">{KIND_LABELS[kind]}</span>
            <span className="add-light-option-hint">{KIND_HINTS[kind]}</span>
          </button>
        ))}
    </div>
  )
}

function DesignEditor({
  design,
  allChannelTargets,
  claimedBy,
  activeDesignIdSet,
  scenes,
  scenesById,
  lightNameById,
  commonRoomAspect,
  waveLights,
  restGradientLightIds,
  onChange,
}: {
  design: LightDesign
  allChannelTargets: ChannelLightTarget[]
  claimedBy: Map<number, LightDesign[]>
  activeDesignIdSet: Set<string>
  scenes: { id: string; metadata?: { name?: string } }[]
  scenesById: Map<string, { id: string; metadata?: { name?: string } }>
  lightNameById: Map<string, string>
  commonRoomAspect: RoomAspectExtents | undefined
  waveLights: WaveLightPoint[]
  restGradientLightIds: Set<string>
  onChange: (next: LightDesign) => void
}) {
  const [openColorField, setOpenColorField] = useState<string | null>(null)

  const toggleChannel = (channelId: number) => {
    const claimed = design.channelIds.includes(channelId)
    if (!claimed && design.kind === 'gradient' && !isGradientChannelClaimable(channelId)) return
    const nextIds = claimed ? design.channelIds.filter((id) => id !== channelId) : [...design.channelIds, channelId]
    onChange(withClaimedChannels(design, nextIds, allChannelTargets))
  }

  const isGradientChannelClaimable = (channelId: number): boolean => {
    const lightId = allChannelTargets.find((c) => c.channelId === channelId)?.lightId
    return Boolean(lightId && restGradientLightIds.has(lightId))
  }

  const updateBand = (bandId: string, patch: Partial<GradientBand>) => {
    if (design.kind === 'gradient') {
      onChange({ ...design, bands: design.bands.map((b) => (b.id === bandId ? { ...b, ...patch } : b)) })
      return
    }
    if (design.kind !== 'audio') return
    onChange({ ...design, bands: design.bands.map((b) => (b.id === bandId ? { ...b, ...patch } : b)) })
  }
  const changeGradientDriver = (band: GradientBand, driver: GradientDriver) => {
    const colorSource: ColorSource =
      driver === 'music' && band.colorSource.kind === 'multi'
        ? { kind: 'fixed', color: band.colorSource.colors[0] ?? { r: 255, g: 255, b: 255 } }
        : band.colorSource
    if (design.kind !== 'gradient') return
    onChange({ ...design, bands: withGradientDriver(design.bands, band.id, { driver, colorSource }) })
  }
  const toggleGradientBandReactive = (next: boolean) => {
    if (design.kind !== 'gradient') return
    onChange({ ...design, bandReactive: next, bands: syncGradientBands(design.bands, design.colors.length) })
  }
  const addBand = () => {
    if (design.kind !== 'audio') return
    onChange({ ...design, bands: [...design.bands, createDefaultBand()] })
  }
  const removeBand = (bandId: string) => {
    if (design.kind !== 'audio') return
    onChange({
      ...design,
      bands: design.bands.filter((b) => b.id !== bandId),
      channelMappings: design.channelMappings.map((m) => ({ ...m, bandIds: m.bandIds.filter((id) => id !== bandId) })),
    })
  }

  const updateMapping = (channelId: number, patch: Partial<ChannelMapping>) => {
    if (design.kind !== 'audio') return
    onChange({
      ...design,
      channelMappings: design.channelMappings.map((m) => (m.channelId === channelId ? { ...m, ...patch } : m)),
    })
  }
  const toggleMappingBand = (channelId: number, bandId: string) => {
    if (design.kind !== 'audio') return
    const mapping = design.channelMappings.find((m) => m.channelId === channelId)
    if (!mapping) return
    const has = mapping.bandIds.includes(bandId)
    updateMapping(channelId, { bandIds: has ? mapping.bandIds.filter((id) => id !== bandId) : [...mapping.bandIds, bandId] })
  }

  const changeGradientStyle = (style: GradientStyle) => {
    if (design.kind !== 'gradient') return
    const { minColors, maxColors } = GRADIENT_STYLES[style]
    const prev = design.colors
    const colors =
      prev.length > maxColors
        ? prev.slice(0, maxColors)
        : prev.length < minColors
          ? [...prev, ...Array.from({ length: minColors - prev.length }, () => prev[prev.length - 1] ?? { r: 255, g: 255, b: 255 })]
          : prev
    onChange({ ...design, style, colors, bands: design.bandReactive ? syncGradientBands(design.bands, colors.length) : design.bands })
  }

  const orientationModulated = design.kind === 'gradient' && isKindFieldModulated(design, 'gradient:orientation')
  const directionModulated = design.kind === 'gradient' && isKindFieldModulated(design, 'gradient:direction')
  const orientationMatters = design.kind === 'gradient' && (design.colors.length > 2 || design.rotationMode === 'off' || design.bandReactive)
  const orderedChannelTargets = useMemo(() => {
    const claimedHere: ChannelLightTarget[] = []
    const free: ChannelLightTarget[] = []
    const usedElsewhere: ChannelLightTarget[] = []
    for (const c of allChannelTargets) {
      if (design.channelIds.includes(c.channelId)) claimedHere.push(c)
      else if ((claimedBy.get(c.channelId) ?? []).length > 0) usedElsewhere.push(c)
      else free.push(c)
    }
    return [...claimedHere, ...free, ...usedElsewhere]
  }, [allChannelTargets, design.channelIds, claimedBy])

  const channelCountByLightId = useMemo(() => {
    const counts = new Map<string, number>()
    for (const c of allChannelTargets) {
      if (c.lightId) counts.set(c.lightId, (counts.get(c.lightId) ?? 0) + 1)
    }
    return counts
  }, [allChannelTargets])

  const modulatorTargetOptions = useMemo(
    () => (design.kind !== 'audio' ? [{ value: 'design:brightness', label: 'Brightness' }] : [
      { value: 'design:brightness', label: 'Brightness' },
      { value: 'design:sensitivity', label: 'Design sensitivity' },
      { value: 'design:softness', label: 'Softness' },
      { value: 'design:sharpness', label: 'Sharpness' },
    ]),
    [design.kind],
  )

  const openColorFieldData = ((): { label: string; color: RgbColor; onChange: (color: RgbColor) => void } | null => {
    if (openColorField === null) return null
    if (openColorField === 'color' && design.kind === 'static') {
      return { label: 'Color', color: design.color, onChange: (color) => onChange({ ...design, color }) }
    }
    if (openColorField === 'strobe:color' && design.kind === 'strobe' && design.colorSource.kind === 'fixed') {
      return {
        label: 'Color',
        color: design.colorSource.color,
        onChange: (color) => onChange({ ...design, colorSource: { kind: 'fixed', color } }),
      }
    }
    if (openColorField === 'wave:color' && design.kind === 'wave' && design.colorSource.kind === 'fixed') {
      return {
        label: 'Color',
        color: design.colorSource.color,
        onChange: (color) => onChange({ ...design, colorSource: { kind: 'fixed', color } }),
      }
    }
    if (openColorField === 'fade:start' && design.kind === 'fade' && design.startColorSource.kind === 'fixed') {
      return {
        label: 'Start color',
        color: design.startColorSource.color,
        onChange: (color) => onChange({ ...design, startColorSource: { kind: 'fixed', color } }),
      }
    }
    if (openColorField === 'fade:end' && design.kind === 'fade' && design.endColorSource.kind === 'fixed') {
      return {
        label: 'End color',
        color: design.endColorSource.color,
        onChange: (color) => onChange({ ...design, endColorSource: { kind: 'fixed', color } }),
      }
    }
    if (openColorField.startsWith('band:') && (design.kind === 'audio' || design.kind === 'gradient')) {
      const bandId = openColorField.slice('band:'.length)
      const band = design.bands.find((b) => b.id === bandId)
      if (band && band.colorSource.kind === 'fixed') {
        return {
          label: `${design.kind === 'gradient' ? gradientDriverLabel(design.bands.findIndex((b) => b.id === bandId)) : band.label} color`,
          color: band.colorSource.color,
          onChange: (color) => updateBand(bandId, { colorSource: { kind: 'fixed', color } }),
        }
      }
    }
    return null
  })()

  const openMultiColorFieldData = ((): { label: string; colors: RgbColor[]; onChange: (colors: RgbColor[]) => void } | null => {
    if (openColorField === null || !openColorField.startsWith('multi:')) return null
    const key = openColorField.slice('multi:'.length)
    if (key === 'strobe:color' && design.kind === 'strobe' && design.colorSource.kind === 'multi') {
      return {
        label: 'Colors',
        colors: design.colorSource.colors,
        onChange: (colors) => onChange({ ...design, colorSource: { kind: 'multi', colors } }),
      }
    }
    if (key === 'fade:start' && design.kind === 'fade' && design.startColorSource.kind === 'multi') {
      return {
        label: 'Colors',
        colors: design.startColorSource.colors,
        onChange: (colors) => onChange({ ...design, startColorSource: { kind: 'multi', colors } }),
      }
    }
    if (key === 'wave:color' && design.kind === 'wave' && design.colorSource.kind === 'multi') {
      return {
        label: 'Colors',
        colors: design.colorSource.colors,
        onChange: (colors) => onChange({ ...design, colorSource: { kind: 'multi', colors } }),
      }
    }
    if (key.startsWith('band:') && design.kind === 'gradient') {
      const band = design.bands.find((b) => b.id === key.slice('band:'.length))
      if (band && band.colorSource.kind === 'multi') {
        return {
          label: 'Colors',
          colors: band.colorSource.colors,
          onChange: (colors) => updateBand(band.id, { colorSource: { kind: 'multi', colors } }),
        }
      }
    }
    return null
  })()

  return (
    <fieldset className="field">
      <legend>Editing: {design.name}</legend>

      <div className="design-editor-top-row">
        <div className="design-editor-top-col primary">
          <fieldset className="field">
            <legend>General</legend>
            <label className="field">
              <span>Name</span>
              <input type="text" name="design-name" value={design.name} onChange={(e) => onChange({ ...design, name: e.target.value })} />
            </label>

            <div className="design-editor-knobs-row">
              <label data-help-key="design:brightness" className="field-hint knob-field-hint" title={design.kind === 'gradient' ? 'The bridge takes only colors for a gradient, no brightness' : "Master dimmer for this design's own output -- doesn't change how reactive it is, just caps how bright its lights are allowed to get"}>
                Brightness
                <Knob
                  label="Design brightness"
                  min={0}
                  max={1}
                  step={0.05}
                  value={design.brightness}
                  onChange={(v) => onChange({ ...design, brightness: v })}
                  formatValue={(v) => `${Math.round(v * 100)}%`}
                  disabled={design.kind === 'gradient'}
                />
              </label>
              {design.kind === 'audio' && (
                <>
                  <label data-help-key="design:sensitivity" className="field-hint knob-field-hint">
                    Sensitivity
                    <Knob
                      label="Design sensitivity"
                      min={0.1}
                      max={3}
                      step={0.1}
                      value={design.sensitivity}
                      onChange={(v) => onChange({ ...design, sensitivity: v })}
                      formatValue={(v) => `${v.toFixed(1)}×`}
                    />
                  </label>
                  <label data-help-key="design:softness" className="field-hint knob-field-hint" title="Scales every band's own attack/release toward a heavily-smoothed ~800ms, on top of whatever each band's own timing already is">
                    Softness
                    <Knob
                      label="Design softness"
                      min={0}
                      max={1}
                      step={0.05}
                      value={design.softness}
                      onChange={(v) => onChange({ ...design, softness: v })}
                      formatValue={(v) => `${Math.round(v * 100)}%`}
                    />
                  </label>
                  <label data-help-key="design:sharpness" className="field-hint knob-field-hint" title="Pushes every band's own final envelope value further toward fully off/fully on, on top of each band's own sharpness">
                    Sharpness
                    <Knob
                      label="Design sharpness"
                      min={0}
                      max={1}
                      step={0.05}
                      value={design.sharpness}
                      onChange={(v) => onChange({ ...design, sharpness: v })}
                      formatValue={(v) => `${Math.round(v * 100)}%`}
                    />
                  </label>
                </>
              )}
            </div>
          </fieldset>
        </div>

        <div className="design-editor-top-col modulators">
          <ModulatorsBox
            modulators={design.modulators}
            onChange={(next) => onChange({ ...design, modulators: next })}
            targetOptions={modulatorTargetOptions}
          />
        </div>

        <div className="design-editor-top-col channels">
            <fieldset className="field">
              <legend>Channels</legend>
              <div className="channel-list">
              {orderedChannelTargets.map((c) => {
                const claimed = design.channelIds.includes(c.channelId)
                const mapping = design.kind === 'audio' ? design.channelMappings.find((m) => m.channelId === c.channelId) : undefined
                const otherOwners = (claimedBy.get(c.channelId) ?? []).filter((d) => d.id !== design.id)
                const activeOtherOwners = otherOwners.filter((d) => activeDesignIdSet.has(d.id))
                const conflict = !claimed && activeOtherOwners.length > 0
                const name = channelDisplayName(c, lightNameById, channelCountByLightId)
                const gradientEligible = design.kind !== 'gradient' || isGradientChannelClaimable(c.channelId)
                const gradientIneligible = !claimed && !gradientEligible
                return (
                  <div key={c.channelId} className="channel-row">
                    <label
                      className="checkbox-row"
                      title={
                        conflict
                          ? `Also claimed by active design(s): ${activeOtherOwners.map((d) => d.name).join(', ')}`
                          : gradientIneligible
                            ? 'Not marked "Via REST gradient" for this light yet -- set that on the Entertainment tab\'s own per-light segmentation radio first.'
                            : undefined
                      }
                    >
                      <PowerSwitch on={claimed} disabled={gradientIneligible} onToggle={async () => toggleChannel(c.channelId)} />
                      <span className="channel-row-name">
                        {conflict ? '⚠ ' : ''}
                        {name}
                      </span>
                    </label>
                    <div className="channel-row-owner">
                      {claimed ? design.name : otherOwners.length > 0 ? otherOwners.map((d) => d.name).join(', ') : ''}
                    </div>
                    {claimed && design.kind === 'audio' && mapping && (
                      <div className="channel-band-toggles">
                        {design.bands.map((band) => (
                          <label key={band.id} className="checkbox-row">
                            <PowerSwitch
                              on={mapping.bandIds.includes(band.id)}
                              onToggle={async () => toggleMappingBand(c.channelId, band.id)}
                            />
                            {band.label}
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
              {allChannelTargets.length === 0 && <p className="entry-notice entry-notice-neutral">No channels in this area.</p>}
              </div>
            </fieldset>
        </div>
      </div>

      {design.kind === 'static' && (
        <div className="field">
          <span>Color</span>
          <button
            type="button"
            className="color-field-swatch"
            style={{ background: rgbToCss([design.color.r, design.color.g, design.color.b]) }}
            aria-label="Choose color"
            onClick={() => setOpenColorField('color')}
          />
        </div>
      )}

      {design.kind === 'gradient' && (
        <fieldset className="field">
          <legend>Gradient</legend>
          <p className="field-hint">
            Works with lights set to "Via REST gradient" in the area's light list on the Entertainment tab. Other lights
            are greyed out under Channels.
          </p>
          <div className="design-kind-row">
            <fieldset className="field design-kind-box gradient-settings-box">
              <legend>Settings</legend>
              <div className="knob-grid">
                <label data-help-key="gradient:style" className="field-hint knob-field-hint">
                  Style
                  <ChoiceKnob
                    label="Gradient style"
                    options={GRADIENT_STYLE_KEYS}
                    value={design.style}
                    onChange={changeGradientStyle}
                    formatOption={(style) => GRADIENT_STYLES[style].label}
                  />
                </label>
                <label
                  data-help-key="gradient:orientation"
                  className="field-hint knob-field-hint"
                  title={
                    orientationMatters
                      ? 'Order of the colors along the light'
                      : 'With two colors and Rotation on, both orders look the same'
                  }
                >
                  Orientation
                  <ChoiceKnob
                    label="Orientation"
                    options={GRADIENT_ORIENTATIONS}
                    value={design.reversed ? 'reversed' : 'normal'}
                    onChange={(orientation) => onChange({ ...design, reversed: orientation === 'reversed' })}
                    formatOption={(orientation) => (orientationModulated ? 'Modulated' : orientation === 'reversed' ? 'Reversed' : 'Normal')}
                    disabled={!orientationMatters || orientationModulated}
                  />
                </label>
                <label data-help-key="gradient:rotation" className="field-hint knob-field-hint">
                  Rotation
                  <ChoiceKnob
                    label="Rotation mode"
                    options={GRADIENT_ROTATION_MODES}
                    value={design.rotationMode}
                    onChange={(rotationMode) => onChange({ ...design, rotationMode })}
                    formatOption={(mode) => GRADIENT_ROTATION_MODE_LABELS[mode]}
                  />
                </label>
                <label
                  data-help-key="gradient:direction"
                  className="field-hint knob-field-hint"
                  title="Which way Rotation moves the colors. Orientation above sets their order."
                >
                  Direction
                  <ChoiceKnob
                    label="Rotation direction"
                    options={GRADIENT_ROTATION_DIRECTIONS}
                    value={design.rotationDirection}
                    onChange={(rotationDirection) => onChange({ ...design, rotationDirection })}
                    formatOption={(dir) => (directionModulated ? 'Modulated' : GRADIENT_ROTATION_DIRECTION_LABELS[dir])}
                    disabled={design.rotationMode === 'off' || directionModulated}
                  />
                </label>
                <label data-help-key="gradient:every" className="field-hint knob-field-hint" title="How often Rotation moves the colors when it is set to Timer">
                  Every
                  <Knob
                    label="Rotate every"
                    min={100}
                    max={5000}
                    step={100}
                    value={design.rotationEveryMs}
                    onChange={(v) => onChange({ ...design, rotationEveryMs: v })}
                    formatValue={(v) => `${Math.round(v)}ms`}
                    disabled={design.rotationMode !== 'timer'}
                  />
                </label>
                <BeatSyncKnobs
                  everyBeats={design.rotationEveryBeats}
                  onEveryBeatsChange={(v) => v !== 'off' && onChange({ ...design, rotationEveryBeats: v })}
                  minConfidence={design.rotationMinConfidence}
                  onMinConfidenceChange={(v) => onChange({ ...design, rotationMinConfidence: v })}
                  disabled={design.rotationMode !== 'beat'}
                />
                <label
                  data-help-key="gradient:source"
                  className="field-hint knob-field-hint"
                  title="Fixed keeps the colors as set. Drivers gives each color its own driver: fixed, time or music"
                >
                  Source
                  <ChoiceKnob
                    label="Color source"
                    options={GRADIENT_COLOR_SOURCES}
                    value={design.bandReactive ? 'drivers' : 'fixed'}
                    onChange={(source) => toggleGradientBandReactive(source === 'drivers')}
                    formatOption={(source) => (source === 'drivers' ? 'Drivers' : 'Fixed')}
                  />
                </label>
              </div>
              <p className="field-hint">
                Rotation moves the colors along the light, either at a fixed interval or in time with the beat.
              </p>
              <div className="field">
                <span>Colors</span>
                <p className="field-hint">
                  {GRADIENT_STYLES[design.style].minColors === GRADIENT_STYLES[design.style].maxColors
                    ? `${GRADIENT_STYLES[design.style].label} is always exactly ${GRADIENT_STYLES[design.style].minColors} colors -- no add/remove here.`
                    : `${GRADIENT_STYLES[design.style].minColors}-${GRADIENT_STYLES[design.style].maxColors} colors for this style.`}
                </p>
                <GradientWheelPicker
                  colors={design.colors}
                  minColors={GRADIENT_STYLES[design.style].minColors}
                  maxColors={GRADIENT_STYLES[design.style].maxColors}
                  onChange={(colors, removedIndex) =>
                    onChange({
                      ...design,
                      colors,
                      bands: syncGradientBands(design.bands, colors.length, removedIndex),
                    })
                  }
                />
              </div>
            </fieldset>
            <div className="band-box-modulators">
              <ModulatorsBox
                modulators={design.kindModulators}
                onChange={(next) => onChange({ ...design, kindModulators: next })}
                targetOptions={kindTargetOptions(GRADIENT_MODULATABLE_FIELDS, (target) => gradientFieldRequires(target, design))}
              />
            </div>
            {design.bandReactive &&
              design.bands.map((band, i) => {
                const title = gradientDriverLabel(i)
                const color = design.colors[i]
                return (
                  <fieldset key={band.id} className="field design-kind-box gradient-driver-box">
                    <legend>
                      {color && <span className="gradient-driver-dot" style={{ background: rgbToCss([color.r, color.g, color.b]) }} />}
                      {title}
                    </legend>
                    <label
                      data-help-key="gradient:driver"
                      className="field-hint knob-field-hint"
                      title="Fixed keeps the color of the wheel, Time fades it to a second color, Music moves it there with the sound"
                    >
                      Driver
                      <ChoiceKnob
                        label={title}
                        options={GRADIENT_DRIVERS}
                        value={band.driver}
                        onChange={(driver) => changeGradientDriver(band, driver)}
                        formatOption={(driver) => GRADIENT_DRIVER_LABELS[driver]}
                      />
                    </label>
                    <label data-help-key="gradient:fade-duration" className="field-hint knob-field-hint" title="How long one fade takes. With Multicolor, one round through all colors">
                      Duration
                      <Knob
                        label={`${title} fade duration`}
                        min={0.5}
                        max={30}
                        step={0.5}
                        value={band.fadeMs / 1000}
                        onChange={(v) => updateBand(band.id, { fadeMs: Math.round(v * 1000) })}
                        formatValue={(v) => `${v.toFixed(1)}s`}
                        disabled={band.driver !== 'time'}
                      />
                    </label>
                    <label data-help-key="gradient:fade-end" className="field-hint knob-field-hint" title="Back fades to the wheel color again, Restart jumps to it. Multicolor always runs in a loop">
                      At the end
                      <ChoiceKnob
                        label={`${title} at the end`}
                        options={GRADIENT_FADE_ENDS}
                        value={band.fadeBack ? 'back' : 'restart'}
                        onChange={(end) => updateBand(band.id, { fadeBack: end === 'back' })}
                        formatOption={(end) => (end === 'back' ? 'Back' : 'Restart')}
                        disabled={band.driver !== 'time' || band.colorSource.kind === 'multi'}
                      />
                    </label>
                    <div className="design-editor-color-col">
                      <span className="field-hint">{band.driver === 'music' ? 'Moves to' : 'Fades to'}</span>
                      <ColorSourceEditor
                        colorSource={band.colorSource}
                        onChange={(colorSource) => updateBand(band.id, { colorSource })}
                        scenes={scenes}
                        scenesById={scenesById}
                        fieldKey={`band:${band.id}`}
                        setOpenColorField={setOpenColorField}
                        idPrefix={`band-${band.id}`}
                        allowMulti={band.driver !== 'music'}
                        disabled={band.driver === 'fixed'}
                      />
                    </div>
                  </fieldset>
                )
              })}
          </div>
          {gradientUsesMusic(design) && (
            <fieldset className="field">
              <legend>Bands</legend>
              {design.bands.map(
                (band, i) =>
                  band.driver === 'music' && (
                    <BandBox
                      key={band.id}
                      title={gradientDriverLabel(i)}
                      band={band}
                      siblingBands={design.bands.filter((b) => b.id !== band.id && b.driver === 'music')}
                      onChange={(patch) => updateBand(band.id, patch)}
                    />
                  ),
              )}
            </fieldset>
          )}
        </fieldset>
      )}

      {design.kind === 'fade' && (
        <fieldset className="field">
          <legend>Fade</legend>
          <div className="design-kind-row">
            <fieldset className="field design-kind-box">
              <legend>Settings</legend>
              <div className="design-editor-colors-row">
                {design.startColorSource.kind === 'multi' ? (
                  <div className="field">
                    <span>Colors</span>
                    <div className="design-editor-color-col">
                      <ColorSourceEditor
                        colorSource={design.startColorSource}
                        onChange={(startColorSource) => onChange({ ...design, startColorSource })}
                        scenes={scenes}
                        scenesById={scenesById}
                        fieldKey="fade:start"
                        setOpenColorField={setOpenColorField}
                        idPrefix="fade-start"
                        allowMulti
                      />
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="field">
                      <span>Start color</span>
                      <div className="design-editor-color-col">
                        <ColorSourceEditor
                          colorSource={design.startColorSource}
                          onChange={(startColorSource) => onChange({ ...design, startColorSource })}
                          scenes={scenes}
                          scenesById={scenesById}
                          fieldKey="fade:start"
                          setOpenColorField={setOpenColorField}
                          idPrefix="fade-start"
                          allowMulti
                        />
                      </div>
                    </div>
                    <div className="field">
                      <span>End color</span>
                      <div className="design-editor-color-col">
                        <ColorSourceEditor
                          colorSource={design.endColorSource}
                          onChange={(endColorSource) => onChange({ ...design, endColorSource })}
                          scenes={scenes}
                          scenesById={scenesById}
                          fieldKey="fade:end"
                          setOpenColorField={setOpenColorField}
                          idPrefix="fade-end"
                        />
                      </div>
                    </div>
                  </>
                )}
              </div>
              <div className="design-editor-knobs-row">
                {fadeModulatableFields(design).map((f) => (
                  <label key={f.target} data-help-key={f.target} className="field-hint knob-field-hint" title={f.title}>
                    {f.label}
                    <Knob
                      label={`Fade ${f.label.toLowerCase()}`}
                      min={f.min}
                      max={f.max}
                      step={f.step}
                      value={f.get(design)}
                      onChange={(v) => onChange(f.set(design, v))}
                      formatValue={f.formatValue}
                    />
                  </label>
                ))}
              </div>
              {design.startColorSource.kind !== 'multi' && (
                <label
                  className="checkbox-row"
                  title="After reaching the end color, fades back to the start instead of snapping -- repeats back and forth forever"
                >
                  <PowerSwitch on={design.reverse} onToggle={async (next) => onChange({ ...design, reverse: next })} />
                  Reverse (fade back)
                </label>
              )}
            </fieldset>
            <div className="band-box-modulators">
              <ModulatorsBox
                modulators={design.kindModulators}
                onChange={(next) => onChange({ ...design, kindModulators: next })}
                targetOptions={fadeModulatableFields(design).map((f) => ({ value: f.target, label: f.label, modulationKinds: f.modulationKinds }))}
                isTargetValid={(target) => fadeModulatableFields(design).some((f) => f.target === target)}
              />
            </div>
          </div>
        </fieldset>
      )}

      {design.kind === 'strobe' && (
        <fieldset className="field">
          <legend>Strobe</legend>
          <p className="entry-notice design-kind-notice" role="alert">
            ⚠️ Rapid flashing can trigger seizures in people with photosensitive epilepsy, even if
            they've never had one before. Don't point this at anyone, warn people in the room before
            activating it, and keep frequency/burst length conservative.
          </p>
          <div className="design-kind-row">
            <fieldset className="field design-kind-box">
              <legend>Settings</legend>
              <div className="design-editor-colors-row">
                <div className="field">
                  <span>Color</span>
                  <div className="design-editor-color-col">
                    <ColorSourceEditor
                      colorSource={design.colorSource}
                      onChange={(colorSource) => onChange({ ...design, colorSource })}
                      scenes={scenes}
                      scenesById={scenesById}
                      fieldKey="strobe:color"
                      setOpenColorField={setOpenColorField}
                      idPrefix="strobe-color"
                      allowMulti
                    />
                    {design.colorSource.kind === 'multi' && (
                      <select
                        name="strobe-multi-color-mode"
                        value={design.multiColorMode}
                        onChange={(e) => onChange({ ...design, multiColorMode: e.target.value as 'loop' | 'stretch' })}
                        title="Loop: next color every flash, wrapping (red, green, blue, red, ...). Stretch: splits the burst into one solid-color segment per color, several flashes each"
                      >
                        <option value="loop">Loop colors per flash</option>
                        <option value="stretch">Stretch colors across burst</option>
                      </select>
                    )}
                  </div>
                </div>
              </div>
              <div className="design-editor-knobs-row">
                {STROBE_MODULATABLE_FIELDS.map((f) => (
                  <label key={f.target} data-help-key={f.target} className="field-hint knob-field-hint" title={f.title}>
                    {f.label}
                    <Knob
                      label={`Strobe ${f.label.toLowerCase()}`}
                      min={f.min}
                      max={f.max}
                      step={f.step}
                      value={f.get(design)}
                      onChange={(v) => onChange(f.set(design, v))}
                      formatValue={f.formatValue}
                    />
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="band-box-modulators">
              <ModulatorsBox
                modulators={design.kindModulators}
                onChange={(next) => onChange({ ...design, kindModulators: next })}
                targetOptions={STROBE_MODULATABLE_FIELDS.map((f) => ({ value: f.target, label: f.label, modulationKinds: f.modulationKinds }))}
              />
            </div>
          </div>
        </fieldset>
      )}

      {design.kind === 'wave' && (() => {
        const renderWaveKnob = (f: (typeof WAVE_MODULATABLE_FIELDS)[number]) => (
          <label key={f.target} data-help-key={f.target} className="field-hint knob-field-hint" title={f.title}>
            {f.label}
            <Knob
              label={`Wave ${f.label.toLowerCase()}`}
              min={f.min}
              max={f.max}
              step={f.step}
              value={f.get(design)}
              onChange={(v) => onChange(f.set(design, v))}
              formatValue={f.formatValue}
              disabled={waveFieldRequires(f.target, design) !== null}
            />
          </label>
        )
        const renderWaveChoice = (target: string) => {
          const f = WAVE_MODULATABLE_FIELDS.find((field) => field.target === target)!
          const modulated = isKindFieldModulated(design, target)
          return (
            <label data-help-key={f.target} className="field-hint knob-field-hint" title={modulated ? `A modulator is switching this. ${f.title}` : f.title}>
              {f.label}
              <ChoiceKnob
                label={`Wave ${f.label.toLowerCase()}`}
                options={f.optionLabels!.map((_, i) => i)}
                value={f.get(design)}
                onChange={(v) => onChange(f.set(design, v))}
                formatOption={(v) => (modulated ? 'Modulated' : f.formatValue(v))}
                disabled={modulated || waveFieldRequires(target, design) !== null}
              />
            </label>
          )
        }
        const rateField = WAVE_MODULATABLE_FIELDS.find((f) => f.target === 'wave:rateHz')!
        const angleField = WAVE_MODULATABLE_FIELDS.find((f) => f.target === 'wave:angleDeg')!
        const speedField = WAVE_MODULATABLE_FIELDS.find((f) => f.target === 'wave:speed')!
        const depthField = WAVE_MODULATABLE_FIELDS.find((f) => f.target === 'wave:depth')!
        const dutyCycleField = WAVE_MODULATABLE_FIELDS.find((f) => f.target === 'wave:dutyCycle')!
        const decayField = WAVE_MODULATABLE_FIELDS.find((f) => f.target === 'wave:decay')!
        const resolutionField = WAVE_MODULATABLE_FIELDS.find((f) => f.target === 'wave:gridSteps')!
        const canBeRadial = design.waveForm === 'radial' || isKindFieldModulated(design, 'wave:waveForm')
        return (
          <fieldset className="field">
            <legend>Wave</legend>
            <div className="design-kind-row">
              <fieldset className="field design-kind-box wave-settings-box">
                <legend>Settings</legend>
                <div className="wave-settings-top">
                  <div className="wave-settings-preview-col">
                    <WaveSignalPreview design={design} />
                    <WavePreview
                      roomAspect={commonRoomAspect}
                      lights={waveLights}
                      design={design}
                      onPickOrigin={canBeRadial ? (x, z) => onChange({ ...design, originX: x, originZ: z }) : undefined}
                    />
                  </div>
                  <div className="wave-settings-controls-col">
                    <div className="knob-grid">
                      {renderWaveChoice('wave:source')}
                      {renderWaveChoice('wave:waveForm')}
                    </div>
                    <div className="field">
                      <span>Color</span>
                      <div className="design-editor-color-col">
                        <ColorSourceEditor
                          colorSource={design.colorSource}
                          onChange={(colorSource) => onChange({ ...design, colorSource })}
                          scenes={scenes}
                          scenesById={scenesById}
                          fieldKey="wave:color"
                          setOpenColorField={setOpenColorField}
                          idPrefix="wave-color"
                          allowMulti
                        />
                      </div>
                    </div>
                    {design.colorSource.kind === 'multi' && (
                      <label className="field" title="Loop repeats the color list once per travelled wavelength (ring by ring); Stretch holds one solid gradient across the whole room">
                        <span>Multicolor mode</span>
                        <div className="design-editor-color-col">
                          <select
                            name="wave-multi-color-mode"
                            value={design.multiColorMode}
                            onChange={(e) => onChange({ ...design, multiColorMode: e.target.value as 'loop' | 'stretch' })}
                          >
                            <option value="loop">Loop</option>
                            <option value="stretch">Stretch</option>
                          </select>
                        </div>
                      </label>
                    )}
                    <div className="knob-grid">
                      {renderWaveChoice('wave:shape')}
                      {renderWaveChoice('wave:invert')}
                      {renderWaveKnob(rateField)}
                      {renderWaveKnob(angleField)}
                    </div>
                  </div>
                </div>
                <div className="knob-grid">
                  {renderWaveKnob(speedField)}
                  {renderWaveKnob(depthField)}
                  <label data-help-key="wave:smoothing" className="field-hint knob-field-hint" title={WAVE_SMOOTHING_TITLE}>
                    Smoothing
                    <Knob
                      label="Wave smoothing"
                      min={0}
                      max={2000}
                      step={50}
                      value={design.tweenMs}
                      onChange={(v) => onChange({ ...design, tweenMs: Math.round(v) })}
                      formatValue={(v) => (v === 0 ? 'Off' : `${Math.round(v)}ms`)}
                    />
                  </label>
                  {renderWaveKnob(resolutionField)}
                  {renderWaveKnob(dutyCycleField)}
                  {renderWaveKnob(decayField)}
                </div>
              </fieldset>
              <div className="band-box-modulators">
                <ModulatorsBox
                  modulators={design.kindModulators}
                  onChange={(next) => onChange({ ...design, kindModulators: next })}
                  targetOptions={kindTargetOptions(WAVE_MODULATABLE_FIELDS, (target) => waveFieldRequires(target, design))}
                />
              </div>
            </div>
            {waveUsesBand(design) && (
              <fieldset className="field">
                <legend>Band</legend>
                <BandBox band={design.band} siblingBands={[]} onChange={(patch) => onChange({ ...design, band: { ...design.band, ...patch } })} />
              </fieldset>
            )}
          </fieldset>
        )
      })()}

      {design.kind === 'audio' && (
      <>
      <fieldset className="field">
        <legend>Bands</legend>
        {design.bands.map((band) => (
          <BandBox
            key={band.id}
            band={band}
            siblingBands={design.bands.filter((b) => b.id !== band.id)}
            onChange={(patch) => updateBand(band.id, patch)}
            onRemove={() => removeBand(band.id)}
            colorEditor={
              <ColorSourceEditor
                colorSource={band.colorSource}
                onChange={(colorSource) => updateBand(band.id, { colorSource })}
                scenes={scenes}
                scenesById={scenesById}
                fieldKey={`band:${band.id}`}
                setOpenColorField={setOpenColorField}
                idPrefix={`band-${band.id}`}
              />
            }
          />
        ))}
        {design.bands.length === 0 && <p className="entry-notice entry-notice-neutral">No bands -- add one to drive anything.</p>}
        <button type="button" onClick={addBand}>
          + Add band
        </button>
      </fieldset>
      </>
      )}

      {openColorFieldData && (
        <ColorPickerDialog
          label={openColorFieldData.label}
          color={openColorFieldData.color}
          onChange={openColorFieldData.onChange}
          onClose={() => setOpenColorField(null)}
        />
      )}
      {openMultiColorFieldData && (
        <MultiColorPickerDialog
          label={openMultiColorFieldData.label}
          colors={openMultiColorFieldData.colors}
          onChange={openMultiColorFieldData.onChange}
          onClose={() => setOpenColorField(null)}
          max={MULTI_COLOR_MAX}
        />
      )}
    </fieldset>
  )
}

function ColorSourceEditor({
  colorSource,
  onChange,
  scenes,
  scenesById,
  fieldKey,
  setOpenColorField,
  idPrefix,
  allowMulti,
  disabled,
}: {
  colorSource: ColorSource
  onChange: (next: ColorSource) => void
  scenes: { id: string; metadata?: { name?: string } }[]
  scenesById: Map<string, { id: string; metadata?: { name?: string } }>
  fieldKey: string
  setOpenColorField: (key: string | null) => void
  idPrefix: string
  allowMulti?: boolean
  disabled?: boolean
}) {
  return (
    <>
      <select
        name={`${idPrefix}-color-kind`}
        value={colorSource.kind}
        disabled={disabled}
        onChange={(e) => {
          const kind = e.target.value as ColorSource['kind']
          onChange(
            kind === 'fixed'
              ? { kind: 'fixed', color: { r: 255, g: 255, b: 255 } }
              : kind === 'multi'
                ? { kind: 'multi', colors: [{ r: 255, g: 0, b: 0 }, { r: 0, g: 255, b: 0 }, { r: 0, g: 0, b: 255 }] }
                : { kind: 'scene', sceneId: scenes[0]?.id ?? '', sceneName: scenes[0]?.metadata?.name ?? '' },
          )
        }}
      >
        <option value="fixed">Fixed color</option>
        <option value="scene">Scene</option>
        {allowMulti && <option value="multi">Multicolor</option>}
      </select>
      {colorSource.kind === 'fixed' ? (
        <button
          type="button"
          className="band-color-fake-select"
          disabled={disabled}
          style={{ background: rgbToCss([colorSource.color.r, colorSource.color.g, colorSource.color.b]) }}
          aria-label="Choose color"
          onClick={() => setOpenColorField(fieldKey)}
        >
          <span className="band-color-fake-select-caret">▾</span>
        </button>
      ) : colorSource.kind === 'multi' ? (
        <button type="button" className="band-color-fake-select" disabled={disabled} aria-label="Choose colors" onClick={() => setOpenColorField(`multi:${fieldKey}`)}>
          <span className="band-color-fake-select-multi-strip">
            {colorSource.colors.map((c, i) => (
              <span key={i} style={{ background: rgbToCss([c.r, c.g, c.b]) }} />
            ))}
          </span>
          <span className="band-color-fake-select-caret">▾</span>
        </button>
      ) : (
        <select
          name={`${idPrefix}-color-scene`}
          value={colorSource.sceneId}
          disabled={disabled}
          onChange={(e) => {
            const scene = scenesById.get(e.target.value)
            onChange({ kind: 'scene', sceneId: e.target.value, sceneName: scene?.metadata?.name ?? '' })
          }}
        >
          <option value="">— Select a scene —</option>
          {scenes.map((s) => (
            <option key={s.id} value={s.id}>
              {s.metadata?.name ?? s.id}
            </option>
          ))}
        </select>
      )}
    </>
  )
}

function ModulatorsBox({
  modulators,
  onChange,
  targetOptions,
  isTargetValid,
}: {
  modulators: Modulator[]
  onChange: (next: Modulator[]) => void
  targetOptions: { value: string; label: string; modulationKinds?: ModulationKind[]; optionLabels?: readonly string[] }[]
  isTargetValid?: (target: string) => boolean
}) {
  const [editingId, setEditingId] = useState<string | null>(() => modulators[0]?.id ?? null)
  const updateModulator = (modId: string, patch: Partial<Modulator>) => {
    onChange(modulators.map((m) => (m.id === modId ? { ...m, ...patch } : m)))
  }
  const addModulator = () => {
    const mod = { ...createDefaultModulator(), target: targetOptions[0]?.value ?? 'design:brightness' }
    onChange([...modulators, mod])
    setEditingId(mod.id)
  }
  const removeModulator = (modId: string) => {
    onChange(modulators.filter((m) => m.id !== modId))
    if (editingId === modId) setEditingId(null)
  }
  const editingModulator = modulators.find((m) => m.id === editingId)
  const selectedTarget = editingModulator && targetOptions.find((opt) => opt.value === editingModulator.target)
  const selectedModulationKinds = selectedTarget?.modulationKinds

  return (
    <fieldset className="field">
      <legend>Modulators</legend>
      {editingModulator && (
        <div className="modulator-edit-form">
          <select
            name={`modulator-target-${editingModulator.id}`}
            value={editingModulator.target}
            onChange={(e) => updateModulator(editingModulator.id, { target: e.target.value, modulationKind: undefined })}
            aria-label="Modulator target"
          >
            {targetOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <select
            name={`modulator-shape-${editingModulator.id}`}
            value={editingModulator.shape}
            onChange={(e) => updateModulator(editingModulator.id, { shape: e.target.value as ModulatorShape })}
            aria-label="Modulator shape"
          >
            {(Object.keys(MODULATOR_SHAPE_LABELS) as ModulatorShape[]).map((shape) => (
              <option key={shape} value={shape}>
                {MODULATOR_SHAPE_LABELS[shape]}
              </option>
            ))}
          </select>
          <div className="modulator-edit-row">
            <BeatSyncKnobs
              everyBeats={editingModulator.syncToBeat ? (editingModulator.syncEveryBeats ?? 1) : 'off'}
              allowOff
              onEveryBeatsChange={(v) =>
                updateModulator(editingModulator.id, v === 'off' ? { syncToBeat: false } : { syncToBeat: true, syncEveryBeats: v })
              }
              minConfidence={editingModulator.syncToBeatMinConfidence ?? 0}
              onMinConfidenceChange={(v) => updateModulator(editingModulator.id, { syncToBeatMinConfidence: v })}
            />
            <label data-help-key="modulator:rate" className="field-hint knob-field-hint">
              Rate
              <Knob
                label="Modulator rate, Hz"
                min={0.05}
                max={5}
                step={0.05}
                value={editingModulator.rateHz}
                onChange={(v) => updateModulator(editingModulator.id, { rateHz: v })}
                formatValue={(v) => `${v.toFixed(2)} Hz`}
                disabled={editingModulator.syncToBeat}
              />
            </label>
            <label
              data-help-key="modulator:offset-x"
              className="field-hint knob-field-hint"
              title="Moves the curve later (right) or earlier (left), as a share of one cycle. Two modulators at the same rate can take turns this way."
            >
              Offset X
              <Knob
                label="Modulator offset X"
                min={-0.5}
                max={0.5}
                step={0.05}
                value={editingModulator.phaseShift ?? 0}
                onChange={(v) => updateModulator(editingModulator.id, { phaseShift: v })}
                formatValue={formatSignedPercent}
              />
            </label>
            <label data-help-key="modulator:depth" className="field-hint knob-field-hint" title="How far the curve swings away from its middle">
              Depth
              <Knob
                label="Modulator depth"
                min={0}
                max={1}
                step={0.05}
                value={editingModulator.depth}
                onChange={(v) => updateModulator(editingModulator.id, { depth: v })}
                formatValue={(v) => `${Math.round(v * 100)}%`}
              />
            </label>
            <label
              data-help-key="modulator:offset-y"
              className="field-hint knob-field-hint"
              title="Moves the whole curve down or up. At 0% it swings around the middle; whatever leaves the box is cut off at its edge."
            >
              Offset Y
              <Knob
                label="Modulator offset Y"
                min={-1}
                max={1}
                step={0.05}
                value={editingModulator.bias ?? 0}
                onChange={(v) => updateModulator(editingModulator.id, { bias: v })}
                formatValue={formatSignedPercent}
              />
            </label>
            {editingModulator.shape === 'stutter' && (
              <label data-help-key="modulator:width" className="field-hint knob-field-hint modulator-width-knob" title="How much of each cycle stays on. Low gives short flashes, high gives short dropouts.">
                Width
                <Knob
                  label="Modulator width"
                  min={0.05}
                  max={0.95}
                  step={0.05}
                  value={editingModulator.pulseWidth ?? 0.5}
                  onChange={(v) => updateModulator(editingModulator.id, { pulseWidth: v })}
                  formatValue={(v) => `${Math.round(v * 100)}%`}
                />
              </label>
            )}
            {selectedModulationKinds && selectedModulationKinds.length > 1 && (
              <label data-help-key="modulator:applies-as" className="field-hint knob-field-hint modulator-applies-as" title="How this modulator's offset combines with the target's own current value">
                Applies as
                <select
                  name={`modulator-kind-${editingModulator.id}`}
                  value={editingModulator.modulationKind ?? selectedModulationKinds[0]}
                  onChange={(e) => updateModulator(editingModulator.id, { modulationKind: e.target.value as ModulationKind })}
                  aria-label="Modulator applies as"
                >
                  {selectedModulationKinds.map((kind) => (
                    <option key={kind} value={kind}>
                      {MODULATION_KIND_LABELS[kind]}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <div className="modulator-preview-row">
            <ModulatorPreview modulator={editingModulator} optionLabels={selectedTarget?.optionLabels} />
            <button type="button" onClick={() => setEditingId(null)}>
              Done
            </button>
          </div>
        </div>
      )}

      {modulators.length > 0 && (
        <div className="modulator-list">
          {modulators.map((mod) => {
            const targetValid = isTargetValid ? isTargetValid(mod.target) : true
            const enabled = mod.enabled !== false && targetValid
            const targetLabel = targetOptions.find((opt) => opt.value === mod.target)?.label ?? mod.target
            return (
              <div
                key={mod.id}
                className={`modulator-row${enabled ? '' : ' modulator-row-muted'}${mod.id === editingId ? ' modulator-row-editing' : ''}`}
              >
                <PowerSwitch
                  on={enabled}
                  onToggle={async (next) => updateModulator(mod.id, { enabled: next })}
                  disabled={!targetValid}
                  title={targetValid ? undefined : 'Modulated property not available'}
                />
                <span className="modulator-row-label">
                  {targetLabel} · {MODULATOR_SHAPE_LABELS[mod.shape]}
                </span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Edit modulator targeting ${targetLabel}`}
                  onClick={() => setEditingId(mod.id === editingId ? null : mod.id)}
                >
                  ✎
                </button>
                <button type="button" className="icon-button" aria-label="Remove modulator" onClick={() => removeModulator(mod.id)}>
                  ✕
                </button>
              </div>
            )
          })}
        </div>
      )}

      <button type="button" className="modulator-add-button" onClick={addModulator}>
        + Add modulator
      </button>
    </fieldset>
  )
}

function bandModulatorTargetOptions(band: FrequencyBand): { value: string; label: string }[] {
  return getBandModulatableFields(band).map((f) => ({ value: f.target, label: f.label, modulationKinds: f.modulationKinds }))
}

const WAVE_SMOOTHING_TITLE =
  'Turning Angle, Speed, Depth, Wave width or Echo decay (or picking a new origin) glides to the new value over roughly this long instead of jumping. Softens modulators on those too. Rate and Resolution always change instantly.'

function kindTargetOptions<T>(fields: ModulatableField<T>[], requiresOf: (target: string) => string | null) {
  return fields.map((f) => {
    const requires = requiresOf(f.target)
    return { value: f.target, label: requires ? `${f.label} (${requires})` : f.label, modulationKinds: f.modulationKinds, optionLabels: f.optionLabels }
  })
}

function BandBox({
  title,
  band,
  siblingBands,
  onChange,
  onRemove,
  colorEditor,
}: {
  title?: string
  band: FrequencyBand
  siblingBands: FrequencyBand[]
  onChange: (patch: Partial<FrequencyBand>) => void
  onRemove?: () => void
  colorEditor?: ReactNode
}) {
  return (
    <div className="band-box">
      <div className="band-box-main">
        <fieldset className="field band-box-settings">
        <legend>{title ?? 'Settings'}</legend>
        <div className="band-box-col-primary">
          {title === undefined && (
            <input
              type="text"
              name={`band-label-${band.id}`}
              className="band-box-name"
              value={band.label}
              onChange={(e) => onChange({ label: e.target.value })}
              aria-label="Band label"
            />
          )}
          <div className="band-box-analyzer">
            <BandRangeEditor
              band={band}
              siblingBands={siblingBands}
              onChange={onChange}
            />
          </div>
          <div className="band-box-knobs">
            {getBandModulatableFields(band).map((f) => (
              <label key={f.target} data-help-key={f.target} className="field-hint knob-field-hint" title={f.title}>
                {f.label}
                <Knob
                  label={`Band ${f.label.toLowerCase()}`}
                  min={f.min}
                  max={f.max}
                  step={f.step}
                  value={f.get(band)}
                  onChange={(v) => onChange(f.set(band, v))}
                  formatValue={f.formatValue}
                />
              </label>
            ))}
            <label data-help-key="band:attack" className="field-hint knob-field-hint" title="How quickly this band's own envelope rises toward a louder reading">
              Attack
              <Knob
                label="Band attack"
                min={0}
                max={1000}
                step={10}
                value={band.attackMs}
                onChange={(v) => onChange({ attackMs: Math.round(v) })}
                formatValue={(v) => `${Math.round(v)}ms`}
              />
            </label>
            <label data-help-key="band:release" className="field-hint knob-field-hint" title="How quickly this band's own envelope falls back toward quiet">
              Release
              <Knob
                label="Band release"
                min={0}
                max={2000}
                step={10}
                value={band.releaseMs}
                onChange={(v) => onChange({ releaseMs: Math.round(v) })}
                formatValue={(v) => `${Math.round(v)}ms`}
              />
            </label>
          </div>
        </div>
        <div className="band-box-controls">
          <select
            name={`band-source-${band.id}`}
            data-help-key="band-source"
            value={band.source}
            onChange={(e) => onChange({ source: e.target.value as BandSource })}
            aria-label="Band source"
          >
            <option value="full">Full spectrum</option>
            <option value="harmonic">Harmonic</option>
            <option value="percussive">Percussive</option>
          </select>
          {colorEditor}
          <select
            name={`band-tween-mode-${band.id}`}
            data-help-key="band:tween"
            value={band.tweenMode}
            onChange={(e) => onChange({ tweenMode: e.target.value as TweenMode })}
          >
            {(Object.keys(TWEEN_LABELS) as TweenMode[]).map((mode) => (
              <option key={mode} value={mode}>
                {TWEEN_LABELS[mode]}
              </option>
            ))}
          </select>
          <select
            name={`band-trigger-mode-${band.id}`}
            data-help-key="band:trigger"
            value={band.triggerMode}
            onChange={(e) => {
              const triggerMode = e.target.value as TriggerMode
              const nextBand = { ...band, triggerMode }
              const modulators = band.modulators.map((m) => (isBandModulatorTargetValid(m.target, nextBand) ? m : { ...m, enabled: false }))
              onChange({ triggerMode, modulators })
            }}
            title="Continuous follows the band's live loudness smoothly; On beat snaps toward a peak/floor on each detected transient"
          >
            <option value="continuous">Continuous</option>
            <option value="onset">On beat</option>
          </select>
        </div>
        </fieldset>
        <div className="band-box-modulators">
          <ModulatorsBox
            modulators={band.modulators}
            onChange={(next) => onChange({ modulators: next })}
            targetOptions={bandModulatorTargetOptions(band)}
            isTargetValid={(target) => isBandModulatorTargetValid(target, band)}
          />
        </div>
        {onRemove && (
            <button type="button" className="button-danger band-box-remove" onClick={onRemove}>
              Remove
            </button>
          )}
      </div>
    </div>
  )
}

type BeatSyncChoice = 'off' | BeatInterval
const BEAT_SYNC_CHOICES: readonly BeatSyncChoice[] = ['off', ...BEAT_INTERVALS]

function BeatSyncKnobs({
  everyBeats,
  onEveryBeatsChange,
  allowOff,
  minConfidence,
  onMinConfidenceChange,
  disabled,
}: {
  everyBeats: BeatSyncChoice
  onEveryBeatsChange: (value: BeatSyncChoice) => void
  allowOff?: boolean
  minConfidence: number
  onMinConfidenceChange: (value: number) => void
  disabled?: boolean
}) {
  return (
    <>
      <label
        data-help-key="beat:sync"
        className="field-hint knob-field-hint"
        title="Follows the detected tempo: 1/1 moves on every beat, 1/2 on every 2nd, 1/4 on every 4th, 1/8 on every 8th"
      >
        Sync to beat
        <ChoiceKnob<BeatSyncChoice>
          label="Sync to beat"
          options={allowOff ? BEAT_SYNC_CHOICES : BEAT_INTERVALS}
          value={everyBeats}
          onChange={onEveryBeatsChange}
          formatOption={(v) => (v === 'off' ? 'Off' : formatBeatInterval(v))}
          disabled={disabled}
        />
      </label>
      <label
        data-help-key="beat:min-confidence"
        className="field-hint knob-field-hint"
        title="How confident the tempo detection has to be before beats count. 0% means any detected tempo counts"
      >
        Min confidence
        <Knob
          label="Sync to beat minimum confidence"
          min={0}
          max={1}
          step={0.05}
          value={minConfidence}
          onChange={onMinConfidenceChange}
          formatValue={(v) => `${Math.round(v * 100)}%`}
          disabled={disabled || everyBeats === 'off'}
        />
      </label>
    </>
  )
}

function ConfirmDeleteDesignDialog({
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
      // oxlint-disable-next-line react/set-state-in-effect -- resetting for a fresh design each time this opens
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
      setError(err instanceof Error ? err.message : 'Failed to delete the design')
      setSubmitting(false)
    }
  }

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <h3>Delete design?</h3>
      <p className="field-hint">Delete "{name}"? This can't be undone.</p>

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

function BeatMeter({ withBar }: { withBar?: boolean }) {
  const [tempo, setTempo] = useState<TempoUpdate | null>(null)
  const [tempoFlashKey, setTempoFlashKey] = useState(0)
  useEffect(
    () =>
      musicSyncEngine.onTempo((update) => {
        setTempo(update)
        if (update.pulse) setTempoFlashKey((k) => k + 1)
      }),
    [],
  )
  return (
    <>
      {withBar ? (
        <span className="beat-bar">
          {[0, 1, 2, 3].map((beat) => {
            const isCurrent = tempo?.beatInBar === beat
            return (
              <span
                key={isCurrent ? `${beat}-${tempoFlashKey}` : beat}
                className={`beat-dot${beat === 0 ? ' beat-dot-downbeat' : ''}${isCurrent ? ' beat-dot-flash' : ''}`}
              />
            )
          })}
        </span>
      ) : (
        <span key={tempoFlashKey} className="beat-dot beat-dot-flash" />
      )}
      <span className="beat-tempo-bpm">
        {tempo?.stabilizing ? 'stabilizing…' : tempo?.bpm ? `${tempo.bpm.toFixed(1)} BPM` : '—'}
        {tempo && !tempo.stabilizing && tempo.confidence > 0 && <span className="field-hint"> ({Math.round(tempo.confidence * 100)}%)</span>}
      </span>
      {withBar && (
        <button
          type="button"
          disabled={tempo?.beatInBar == null}
          title="Tap on the first beat of a bar -- everything synced to 1/2, 1/4 or 1/8 beat then counts from there"
          onPointerDown={() => musicSyncEngine.markDownbeat()}
          onKeyDown={(e) => {
            if (!e.repeat && (e.key === 'Enter' || e.key === ' ')) musicSyncEngine.markDownbeat()
          }}
        >
          This is the 1
        </button>
      )}
    </>
  )
}

function PlaylistEditor({
  playlist,
  designs,
  onChange,
  running,
  currentStepIndex,
  currentStepProgress,
  onToggleRunning,
  onNext,
  currentActiveDesignIds,
}: {
  playlist: Playlist
  designs: LightDesign[]
  onChange: (next: Playlist) => void
  running: boolean
  currentStepIndex: number | null
  currentStepProgress: number
  onToggleRunning: () => void
  onNext: () => void
  currentActiveDesignIds: string[]
}) {
  const addStep = () => {
    const step: PlaylistStep = { id: randomStepId(), name: `Step ${playlist.steps.length + 1}`, designIds: currentActiveDesignIds }
    onChange({ ...playlist, steps: [...playlist.steps, step] })
  }
  const updateStep = (id: string, patch: Partial<PlaylistStep>) => {
    onChange({ ...playlist, steps: playlist.steps.map((s) => (s.id === id ? { ...s, ...patch } : s)) })
  }
  const removeStep = (id: string) => onChange({ ...playlist, steps: playlist.steps.filter((s) => s.id !== id) })
  const moveStep = (index: number, delta: number) => {
    const next = [...playlist.steps]
    const target = index + delta
    if (target < 0 || target >= next.length) return
    ;[next[index], next[target]] = [next[target], next[index]]
    onChange({ ...playlist, steps: next })
  }
  const toggleStepDesign = (stepId: string, designId: string) => {
    const step = playlist.steps.find((s) => s.id === stepId)
    if (!step) return
    const has = step.designIds.includes(designId)
    updateStep(stepId, { designIds: has ? step.designIds.filter((id) => id !== designId) : [...step.designIds, designId] })
  }

  return (
    <div>
      <p className="field-hint">
        Each step replaces which design(s) are active. Beat mode uses real autocorrelation-based
        tempo tracking (see the live readout below once a capture is running).
      </p>

      <div className="playlist-top-row">
        <div className="playlist-top-col advance">
          <fieldset className="field">
            <legend>Advance</legend>
            <label className="field">
              <span>Advance</span>
              <select
                name="playlist-advance-mode"
                value={playlist.advance.mode}
                onChange={(e) => onChange({ ...playlist, advance: { ...playlist.advance, mode: e.target.value as Playlist['advance']['mode'] } })}
              >
                <option value="manual">Manual only</option>
                <option value="timer">Every N seconds</option>
                <option value="beat">Every N beats</option>
              </select>
            </label>
            {playlist.advance.mode === 'timer' && (
              <label className="field">
                <span>Seconds</span>
                <input
                  type="number"
                  name="playlist-advance-seconds"
                  min={1}
                  value={playlist.advance.seconds}
                  onChange={(e) => onChange({ ...playlist, advance: { ...playlist.advance, seconds: Number(e.target.value) } })}
                />
              </label>
            )}
            {playlist.advance.mode === 'beat' && (
              <>
                <label className="field">
                  <span>Beats</span>
                  <input
                    type="number"
                    name="playlist-advance-beats"
                    min={1}
                    value={playlist.advance.beats}
                    onChange={(e) => onChange({ ...playlist, advance: { ...playlist.advance, beats: Number(e.target.value) } })}
                  />
                </label>
                <label data-help-key="beat:min-confidence" className="field">
                  <span>Minimum confidence</span>
                  <Knob
                    label="Playlist minimum beat confidence"
                    min={0}
                    max={1}
                    step={0.05}
                    value={playlist.advance.minConfidence}
                    onChange={(v) => onChange({ ...playlist, advance: { ...playlist.advance, minConfidence: v } })}
                    formatValue={(v) => `${Math.round(v * 100)}%`}
                  />
                  <span className="field-hint">
                    Lower counts a beat even when the music doesn't sound very rhythmic right now; higher only counts a beat when the detected tempo is confident.
                  </span>
                </label>
                <div className="field beat-tempo-row">
                  <span className="beat-tempo-label">Detected tempo</span>
                  <BeatMeter />
                </div>
              </>
            )}
            <label className="field">
              <span>Order</span>
              <select name="playlist-order" value={playlist.order} onChange={(e) => onChange({ ...playlist, order: e.target.value as Playlist['order'] })}>
                <option value="sequential">Sequential</option>
                <option value="random">Random</option>
              </select>
            </label>
          </fieldset>
        </div>

        <div className="playlist-top-col steps">
          <fieldset className="field">
            <legend>Steps</legend>
            {playlist.steps.map((step, i) => {
              const isLive = running && currentStepIndex === i
              const progressPct = isLive ? (playlist.advance.mode === 'manual' ? 100 : Math.round(currentStepProgress * 100)) : 0
              return (
                <div key={step.id} className="entertainment-position-row">
                  <input
                    type="text"
                    name={`playlist-step-name-${step.id}`}
                    value={step.name}
                    onChange={(e) => updateStep(step.id, { name: e.target.value })}
                    className="playlist-step-name"
                    style={isLive ? { background: `linear-gradient(to right, var(--accent-soft) ${progressPct}%, transparent ${progressPct}%)` } : undefined}
                  />
                  {designs.map((d) => (
                    <label key={d.id} className="checkbox-row">
                      <PowerSwitch on={step.designIds.includes(d.id)} onToggle={async () => toggleStepDesign(step.id, d.id)} />
                      {d.name}
                    </label>
                  ))}
                  <button type="button" className="icon-button" aria-label="Move up" onClick={() => moveStep(i, -1)} disabled={i === 0}>
                    ↑
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="Move down"
                    onClick={() => moveStep(i, 1)}
                    disabled={i === playlist.steps.length - 1}
                  >
                    ↓
                  </button>
                  <button type="button" className="icon-button" aria-label="Remove step" onClick={() => removeStep(step.id)}>
                    ✕
                  </button>
                </div>
              )
            })}
            <button type="button" onClick={addStep}>
              + Add step (from what's active now)
            </button>
          </fieldset>
        </div>
      </div>

      <div className="dialog-actions">
        <button type="button" onClick={onToggleRunning} disabled={playlist.steps.length === 0}>
          {running ? 'Stop playlist' : 'Start playlist'}
        </button>
        <button type="button" onClick={onNext} disabled={playlist.steps.length === 0}>
          Next
        </button>
      </div>
    </div>
  )
}
