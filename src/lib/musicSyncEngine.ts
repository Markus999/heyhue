import { claimEntertainmentStream, setEntertainmentChannels as setLiveChannels } from '../api/hueEntertainmentStream'
import type { MusicBackgroundUpdate } from '../api/musicBackgroundStream'
import { SERVER_URL } from '../api/hueRemote'
import { getActiveDesignIds, getLightDesigns, getPlaylist, saveActiveDesignIds } from '../api/hueLightDesigns'
import {
  applyModulatableFields,
  FADE_MODULATABLE_FIELDS,
  getBandModulatableFields,
  resolveDesignForChannels,
  resolveModulatorKinds,
  resolveModulatorOffsets,
  resolveWaveColor,
  easeWaveGeometry,
  beatIndexForDownbeat,
  reanchorBeatIndex,
  sampleWaveDesign,
  scaleByModulator,
  shapeWaveSignal,
  STROBE_MODULATABLE_FIELDS,
  waveDelayMs,
  GRADIENT_MODULATABLE_FIELDS,
  WAVE_MODULATABLE_FIELDS,
  type AudioLightDesign,
  type ChannelMapping,
  type ColorSource,
  type ColorSourceFixed,
  type ColorSourceScene,
  type FadeLightDesign,
  type FrequencyBand,
  type LightDesign,
  type ModulatorBeatSync,
  type Playlist,
  type StrobeLightDesign,
  type WaveGeometry,
  type GradientLightDesign,
  type WaveLightDesign,
  isKindFieldModulated,
  waveUsesBand,
  gradientDriverLabel,
  gradientUsesMusic,
} from './audioReactive'
import { getBridgeScenes, setLightGradient, type BridgeSource } from './bridgeSource'
import { bumpReleaseEpoch } from './releaseLights'
import { compensateRandomPixelatedOrder, GRADIENT_STYLES, isSmoothStyle, type GradientPreview } from './gradientStyles'
import { captureTabAudio, createSilentCapture, type AudioCapture } from './musicCapture'
import {
  averageRgb,
  colorForStateRgb,
  rgbToXy,
  sceneLightStatesFromV2Actions,
  stateHasColor,
  type V2SceneAction,
} from './sceneColor'
import { lerpColor, type RgbColor } from './sceneEffects'
import {
  loadBeatBandRange,
  loadBeatTempoRange,
  saveBeatBandRange,
  saveBeatTempoRange,
  saveMusicSyncPreference,
  type BeatBandRange,
  type BeatTempoRange,
} from './storage'
import { bandEnergy, stepEnvelope } from './musicBands'
import { clampPeriodMs, estimateBpm, findRecentPeakTime, HISTORY_MS as BPM_HISTORY_MS, type BpmEstimate } from './bpmDetector'
import { computeHpss, createHpssRingBuffer, pushHpssFrame, type HpssRingBuffer } from './musicHpss'
import { RIPPLE_GRID_STEPS, type RipplePoint } from './musicRippleCanvas'

const PUSH_INTERVAL_MS = 40

const GRADIENT_PUSH_INTERVAL_MS = 200

const MUSIC_BACKGROUND_BROADCAST_INTERVAL_MS = PUSH_INTERVAL_MS

function downsampleFrame(data: Uint8Array, bucketCount: number): number[] {
  const bucketSize = data.length / bucketCount
  const result: number[] = new Array(bucketCount)
  for (let i = 0; i < bucketCount; i++) {
    const start = Math.floor(i * bucketSize)
    const end = Math.floor((i + 1) * bucketSize)
    let sum = 0
    for (let j = start; j < end; j++) sum += data[j]
    result[i] = end > start ? sum / (end - start) : 0
  }
  return result
}

const SET_FAILURE_THRESHOLD = 5
const SET_BACKOFF_MS = 2000

const WAVE_HISTORY_MS = 15_000

const BEAT_REFRACTORY_MS = 200

const RELEASE_POLL_INTERVAL_MS = 1000

const YIELD_SEND_DRAIN_TIMEOUT_MS = 5000

function isReleasedError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { reason?: unknown }).reason === 'released'
}

export interface ChannelLightTarget {
  channelId: number
  lightId: string | null
  lightIds: string[]
  position?: { x: number; y: number; z: number }
}

export interface LightPreviewUpdate {
  lightId: string
  x: number
  y: number
  brightness: number
}

export interface ChannelPreviewUpdate {
  channelId: number
  r: number
  g: number
  b: number
  gradient?: GradientPreview
}

export interface BandEnvelopeUpdate {
  designId: string
  bandId: string
  label: string
  pure: number
  modified: number
  color?: RgbColor
}

export interface TempoUpdate {
  bpm: number | null
  confidence: number
  pulse: boolean
  stabilizing: boolean
  beatInBar: number | null
}
type TempoListener = (update: TempoUpdate) => void

interface LiveWave {
  wave: WaveLightDesign
  pulseTimeMs: number
}

interface TempoCandidate {
  periodMs: number
  confidence: number
}

const TEMPO_CANDIDATE_MATCH_REL_TOL = 0.06
const TEMPO_PERIOD_SMOOTH_MS = 800
const TEMPO_CONFIDENCE_RISE_MS = 4000
const TEMPO_CONFIDENCE_DECAY_MS = 1200
const TEMPO_STABILIZE_MS = 3000

export interface MusicSyncEngineState {
  capturing: boolean
  withoutAudio: boolean
  driveLights: boolean
  error: string | null
  activeConfigId: string | null
  sourceLabel: string | null
  previewImage: string | null
  activeDesignIds: string[]
  playlistRunning: boolean
  playlistStepIndex: number | null
  gradientPushes: GradientPushDebug[]
  releaseHandover: { configId: string; count: number } | null
}

export interface GradientPushDebug {
  lightId: string
  points: { x: number; y: number }[]
  sentAt: number
  lastError: string | null
}

type Listener = (state: MusicSyncEngineState) => void
type FrameListener = (data: Uint8Array<ArrayBuffer>, nyquist: number) => void
type LightPreviewListener = (updates: LightPreviewUpdate[]) => void
type ChannelPreviewListener = (updates: ChannelPreviewUpdate[]) => void
type BandEnvelopeListener = (updates: BandEnvelopeUpdate[]) => void
type RippleListener = (points: RipplePoint[]) => void
type PlaylistProgressListener = (progress: number, stepIndex: number | null) => void

function clamp255(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)))
}

function applyModulator(offsets: Map<string, number>, target: string, value: number): number {
  const offset = offsets.get(target)
  return offset ? scaleByModulator(value, offset, 1) : value
}

function effectiveMs(bandMs: number, softness: number): number {
  return Math.max(0, bandMs + softness * (800 - bandMs))
}

function tweenedMs(band: FrequencyBand, softness: number): { attack: number; release: number } {
  if (band.tweenMode === 'none') return { attack: 0, release: 0 }
  return {
    attack: band.tweenMode === 'out' ? 0 : effectiveMs(band.attackMs, softness),
    release: band.tweenMode === 'in' ? 0 : effectiveMs(band.releaseMs, softness),
  }
}

function applySharpness(value: number, sharpness: number): number {
  const s = Number.isFinite(sharpness) ? sharpness : 0
  if (s <= 0) return value
  const k = 1 + s * 5
  const x = Math.max(0, Math.min(1, value))
  return x < 0.5 ? 0.5 * (2 * x) ** k : 1 - 0.5 * (2 * (1 - x)) ** k
}

function resolveFadeColor(
  design: Pick<FadeLightDesign, 'startColorSource' | 'startBrightness' | 'endBrightness' | 'durationMs' | 'reverse'>,
  elapsedMs: number,
  startColors: { r: number; g: number; b: number }[],
  endColors: { r: number; g: number; b: number }[],
): { r: number; g: number; b: number; t: number } {
  if (design.startColorSource.kind === 'multi') {
    const duration = Math.max(100, design.durationMs)
    const stopDuration = duration / startColors.length
    const phase = elapsedMs % duration
    const stopIndex = Math.floor(phase / stopDuration)
    const t = (phase % stopDuration) / stopDuration
    const a = startColors[stopIndex % startColors.length]
    const b = startColors[(stopIndex + 1) % startColors.length]
    return { r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t, t }
  }
  const s = startColors[0]
  const e = endColors[0]
  const duration = Math.max(100, design.durationMs)
  const cycleLen = design.reverse ? duration * 2 : duration
  const phase = elapsedMs % cycleLen
  const t = design.reverse ? (phase <= duration ? phase / duration : 1 - (phase - duration) / duration) : phase / duration
  const { startBrightness, endBrightness } = design
  const sr = s.r * startBrightness
  const sg = s.g * startBrightness
  const sb = s.b * startBrightness
  const er = e.r * endBrightness
  const eg = e.g * endBrightness
  const eb = e.b * endBrightness
  return { r: sr + (er - sr) * t, g: sg + (eg - sg) * t, b: sb + (eb - sb) * t, t }
}

function resolveStrobeColor(
  design: StrobeLightDesign,
  elapsedMs: number,
  colors: { r: number; g: number; b: number }[],
): { r: number; g: number; b: number; t: number } {
  const burst = Math.max(50, design.burstMs)
  const cooldown = Math.max(0, design.cooldownMs)
  const cycleLen = burst + cooldown
  const phase = elapsedMs % cycleLen
  if (phase >= burst) return { r: 0, g: 0, b: 0, t: 0 }
  const flashPeriod = 1000 / Math.max(0.1, design.frequencyHz)
  const on = phase % flashPeriod < flashPeriod / 2
  if (!on) return { r: 0, g: 0, b: 0, t: 0 }
  let color: { r: number; g: number; b: number }
  if (design.multiColorMode === 'stretch') {
    const segmentDuration = burst / colors.length
    const segmentIndex = Math.min(colors.length - 1, Math.floor(phase / segmentDuration))
    color = colors[segmentIndex]
  } else {
    const flashIndex = Math.floor(phase / flashPeriod)
    color = colors[flashIndex % colors.length]
  }
  return { r: color.r, g: color.g, b: color.b, t: 1 }
}


class MusicSyncEngine {
  private capture: AudioCapture | null = null
  private starting = false
  private configId: string | null = null
  private source: BridgeSource | null = null
  private channels: ChannelLightTarget[] = []
  private channelPositionById = new Map<number, { x: number; y: number; z: number } | undefined>()
  private designs = new Map<string, LightDesign>()
  private channelIdsClaimedByAnyDesign = new Set<number>()
  private activeDesignIds = new Set<string>()
  private channelWatch = new Map<number, { until: number; fromDesignId: string; fromDesignName: string }>()
  private resolvedBandColors = new Map<string, { r: number; g: number; b: number }>()
  private colorRefreshGeneration = 0
  private gradientTargets = new Map<string, number>()
  private gradientTargetsConfigId: string | null = null
  private driveLights = false
  private streamGeneration: string | null = null
  private editorPreviewMode = false
  private error: string | null = null
  private envelopes = new Map<string, number>()
  private sharedEnvelopes = new Map<string, number>()
  private waveHistory = new Map<string, { t: number; value: number }[]>()
  private waveSmoothState = new Map<string, WaveGeometry & { lastT: number }>()
  private waveCycles = new Map<string, { cycles: number; lastT: number }>()
  private onsetRollingAvg = new Map<string, number>()
  private onsetLastTime = new Map<string, number>()
  private autoRangeMax = new Map<string, number>()
  private autoRangeMin = new Map<string, number>()
  private cycleStartTime = new Map<string, number>()

  private playlist: Playlist | null = null
  private playlistRunning = false
  private playlistStepIndex: number | null = null
  private playlistLastAdvanceTime = 0
  private playlistBeatCount = 0

  private beatBandRange: BeatBandRange = loadBeatBandRange()
  private beatTempoRange: BeatTempoRange = loadBeatTempoRange()
  private lowBandHistory: { t: number; energy: number }[] = []
  private modernBpmEstimate: BpmEstimate = { bpm: null, confidence: 0, periodMs: null }
  private nextPredictedBeatMs: number | null = null
  private nextBeatIndex = 0
  private primaryCandidate: TempoCandidate | null = null
  private secondaryCandidate: TempoCandidate | null = null
  private lastTempoUpdateAt: number | null = null
  private tempoFirstReadingAt: number | null = null
  private tempoListeners = new Set<TempoListener>()

  private hpssBuffer: HpssRingBuffer | null = null

  private loadedConfigId: string | null = null
  private rafId = 0
  private lastPushTime = 0
  private lastGradientPushTime = 0
  private releasedChannelIds = new Set<number>()
  private releasedForGeneration: string | null = null
  private lastGradientDesignPushTime = 0
  private gradientPushDebug = new Map<string, GradientPushDebug>()
  private gradientRotation = new Map<string, { step: number; at: number }>()
  private gradientBandLevels = new Map<string, number>()
  private gradientSendQueue: Promise<void> = Promise.resolve()
  private gradientPendingSends = new Map<string, { points: { color: { xy: { x: number; y: number } } }[]; mode: string }>()
  private gradientSendScheduled = new Set<string>()
  private gradientInFlightLightId: string | null = null
  private consecutiveSetFailures = 0
  private setBackoffUntilMs = 0
  private settingChannels = false
  private lastFrameTime = 0
  private listeners = new Set<Listener>()
  private frameListeners = new Set<FrameListener>()
  private lightPreviewListeners = new Set<LightPreviewListener>()
  private channelPreviewListeners = new Set<ChannelPreviewListener>()
  private bandEnvelopeListeners = new Set<BandEnvelopeListener>()
  private rippleListeners = new Set<RippleListener>()
  private playlistProgressListeners = new Set<PlaylistProgressListener>()
  private lastMusicBackgroundBroadcastAt = 0
  private releaseSeq: number | null = null
  private releasePollTimer: ReturnType<typeof setInterval> | null = null
  private releasePoll: Promise<void> | null = null
  private releasePollQueued = false
  private releaseHandover: { configId: string; count: number } | null = null
  private pendingReleasedConfigId: string | null = null

  getState(): MusicSyncEngineState {
    return {
      capturing: Boolean(this.capture),
      withoutAudio: this.capture?.withoutAudio ?? false,
      driveLights: this.driveLights,
      error: this.error,
      activeConfigId: this.configId,
      sourceLabel: this.capture?.sourceLabel ?? null,
      previewImage: this.capture?.previewImage ?? null,
      activeDesignIds: [...this.activeDesignIds],
      playlistRunning: this.playlistRunning,
      playlistStepIndex: this.playlistStepIndex,
      gradientPushes: [...this.gradientPushDebug.values()],
      releaseHandover: this.releaseHandover,
    }
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    listener(this.getState())
    return () => this.listeners.delete(listener)
  }

  onFrame(listener: FrameListener): () => void {
    this.frameListeners.add(listener)
    return () => this.frameListeners.delete(listener)
  }

  onLightPreview(listener: LightPreviewListener): () => void {
    this.lightPreviewListeners.add(listener)
    return () => this.lightPreviewListeners.delete(listener)
  }

  onChannelPreview(listener: ChannelPreviewListener): () => void {
    this.channelPreviewListeners.add(listener)
    return () => this.channelPreviewListeners.delete(listener)
  }

  onBandEnvelope(listener: BandEnvelopeListener): () => void {
    this.bandEnvelopeListeners.add(listener)
    return () => this.bandEnvelopeListeners.delete(listener)
  }

  onRipple(listener: RippleListener): () => void {
    this.rippleListeners.add(listener)
    return () => this.rippleListeners.delete(listener)
  }

  onPlaylistProgress(listener: PlaylistProgressListener): () => void {
    this.playlistProgressListeners.add(listener)
    return () => this.playlistProgressListeners.delete(listener)
  }

  onTempo(listener: TempoListener): () => void {
    this.tempoListeners.add(listener)
    return () => this.tempoListeners.delete(listener)
  }

  markDownbeat() {
    const { periodMs } = this.modernBpmEstimate
    if (periodMs == null || this.nextPredictedBeatMs == null) return
    this.nextBeatIndex = beatIndexForDownbeat(performance.now(), this.nextPredictedBeatMs, periodMs)
  }

  getCurrentBeatSync(): ModulatorBeatSync | null {
    const { bpm, confidence } = this.modernBpmEstimate
    return bpm != null && this.nextPredictedBeatMs != null ? { bpm, anchorMs: this.nextPredictedBeatMs, beatIndex: this.nextBeatIndex, confidence } : null
  }

  getResolvedBandColor(designId: string, bandId: string): { r: number; g: number; b: number } | undefined {
    return this.resolvedBandColors.get(`${designId}:${bandId}`)
  }

  private resolveColorSource(colorSource: ColorSourceFixed | ColorSourceScene, key: string): { r: number; g: number; b: number } {
    return this.resolvedBandColors.get(key) ?? (colorSource.kind === 'fixed' ? colorSource.color : { r: 255, g: 255, b: 255 })
  }

  private resolveColorSourceList(colorSource: ColorSource, key: string): { r: number; g: number; b: number }[] {
    if (colorSource.kind === 'multi') return colorSource.colors.length > 0 ? colorSource.colors : [{ r: 255, g: 255, b: 255 }]
    return [this.resolveColorSource(colorSource, key)]
  }

  private notify() {
    const state = this.getState()
    this.listeners.forEach((l) => l(state))
  }

  private applyDesigns(designs: LightDesign[]) {
    this.designs = new Map(designs.map((d) => [d.id, d]))
    this.channelIdsClaimedByAnyDesign = new Set(designs.flatMap((d) => d.channelIds))
    const liveDesignIds = new Set(designs.map((d) => d.id))
    for (const key of this.cycleStartTime.keys()) if (!liveDesignIds.has(key)) this.cycleStartTime.delete(key)
    for (const key of this.waveCycles.keys()) if (!liveDesignIds.has(key)) this.waveCycles.delete(key)
    const liveBandKeys = new Set<string>()
    for (const d of designs) {
      if (d.kind === 'strobe') {
        liveBandKeys.add(`${d.id}:level`)
        liveBandKeys.add(`${d.id}:color`)
      } else if (d.kind === 'fade') {
        liveBandKeys.add(`${d.id}:level`)
        liveBandKeys.add(`${d.id}:startColor`)
        liveBandKeys.add(`${d.id}:endColor`)
      } else if (d.kind === 'wave') {
        liveBandKeys.add(`${d.id}:level`)
        liveBandKeys.add(`${d.id}:color`)
        liveBandKeys.add(`${d.id}:${d.band.id}`)
      } else if (d.kind === 'gradient') {
        liveBandKeys.add(`${d.id}:level`)
        for (const b of d.bands) liveBandKeys.add(`${d.id}:${b.id}`)
      } else if (d.kind !== 'audio') {
        liveBandKeys.add(`${d.id}:level`)
      } else {
        for (const b of d.bands) liveBandKeys.add(`${d.id}:${b.id}`)
      }
    }
    for (const key of this.sharedEnvelopes.keys()) if (!liveBandKeys.has(key)) this.sharedEnvelopes.delete(key)
    for (const key of this.gradientBandLevels.keys()) if (!liveBandKeys.has(key)) this.gradientBandLevels.delete(key)
    for (const key of this.waveHistory.keys()) if (!liveBandKeys.has(key)) this.waveHistory.delete(key)
    for (const key of this.resolvedBandColors.keys()) if (!liveBandKeys.has(key)) this.resolvedBandColors.delete(key)
    for (const key of this.onsetRollingAvg.keys()) if (!liveBandKeys.has(key)) this.onsetRollingAvg.delete(key)
    for (const key of this.onsetLastTime.keys()) if (!liveBandKeys.has(key)) this.onsetLastTime.delete(key)
    for (const key of this.autoRangeMax.keys()) if (!liveBandKeys.has(key)) this.autoRangeMax.delete(key)
    for (const key of this.autoRangeMin.keys()) if (!liveBandKeys.has(key)) this.autoRangeMin.delete(key)
    for (const key of this.envelopes.keys()) {
      const bandKey = key.slice(key.indexOf(':') + 1)
      if (!liveBandKeys.has(bandKey)) this.envelopes.delete(key)
    }
    this.scheduleBandColorRefresh()
  }

  private scheduleBandColorRefresh() {
    const source = this.source
    const sceneSources: { key: string; colorSource: ColorSource }[] = []
    const collect = (key: string, colorSource: ColorSource) => {
      if (colorSource.kind === 'fixed') this.resolvedBandColors.set(key, colorSource.color)
      else if (colorSource.kind === 'scene') sceneSources.push({ key, colorSource })
    }
    for (const design of this.designs.values()) {
      if (design.kind === 'audio' || design.kind === 'gradient') {
        for (const band of design.bands) collect(`${design.id}:${band.id}`, band.colorSource)
      } else if (design.kind === 'strobe') {
        collect(`${design.id}:color`, design.colorSource)
      } else if (design.kind === 'fade') {
        collect(`${design.id}:startColor`, design.startColorSource)
        collect(`${design.id}:endColor`, design.endColorSource)
      } else if (design.kind === 'wave') {
        collect(`${design.id}:color`, design.colorSource)
      }
    }
    if (sceneSources.length === 0 || !source) return
    const generation = ++this.colorRefreshGeneration
    void getBridgeScenes(source)
      .then((scenes) => {
        if (generation !== this.colorRefreshGeneration) return
        const scenesById = new Map(scenes.map((s) => [s.id, s]))
        for (const { key, colorSource } of sceneSources) {
          if (colorSource.kind !== 'scene') continue
          const scene = scenesById.get(colorSource.sceneId)
          const actions = (scene?.actions ?? []) as V2SceneAction[]
          const states = Object.values(sceneLightStatesFromV2Actions(actions)).filter(stateHasColor)
          const rgbs = states.map(colorForStateRgb).filter((c): c is [number, number, number] => c !== null)
          this.resolvedBandColors.set(key, rgbs.length > 0 ? rgbToObj(averageRgb(rgbs)) : { r: 255, g: 255, b: 255 })
        }
      })
      .catch(() => {
      })
  }

  setTarget(configId: string, channels: ChannelLightTarget[]) {
    if (this.capture && this.configId && this.configId !== configId) {
      if (!this.isIdlePreview()) return
      this.stop()
    }
    const configChanged = this.configId !== configId
    this.configId = configId
    this.channels = channels
    this.channelPositionById = new Map(channels.map((c) => [c.channelId, c.position]))
    if (configChanged || this.loadedConfigId !== configId) {
      void this.loadSavedDesignState(configId, channels, configChanged)
    }
  }

  private async loadSavedDesignState(configId: string, channels: ChannelLightTarget[], configChanged: boolean) {
    const lightTargets = channels.map((c) => ({ channelId: c.channelId, lightId: c.lightId }))
    const [rawDesigns, rawActive, rawPlaylist] = await Promise.all([
      getLightDesigns(configId),
      getActiveDesignIds(configId),
      configChanged ? getPlaylist(configId) : Promise.resolve(null),
    ])
    if (this.configId !== configId) return
    this.loadedConfigId = configId
    const saved = rawDesigns.map((d) => resolveDesignForChannels(d, lightTargets))
    this.applyDesigns(saved)
    this.activeDesignIds = new Set(rawActive.filter((id) => saved.some((d) => d.id === id)))
    this.takeLightsFromTickers([...this.activeDesignIds])
    if (configChanged) {
      this.playlist = rawPlaylist
      this.playlistStepIndex = null
      this.playlistRunning = false
    }
    this.notify()
  }

  setDesigns(configId: string, designs: LightDesign[]) {
    if (this.capture && this.configId && this.configId !== configId) return
    this.configId = configId
    this.applyDesigns(designs)
    this.activeDesignIds = new Set([...this.activeDesignIds].filter((id) => designs.some((d) => d.id === id)))
    this.notify()
  }

  setActiveDesignIds(configId: string, designIds: string[]) {
    if (this.configId !== configId) return
    const nextActive = new Set(designIds)
    this.takeLightsFromTickers([...nextActive].filter((id) => !this.activeDesignIds.has(id)))
    const deactivated = [...this.activeDesignIds].filter((id) => !nextActive.has(id))
    if (deactivated.length > 0) {
      const until = performance.now() + 5000
      for (const id of deactivated) {
        const design = this.designs.get(id)
        if (!design) continue
        console.debug(
          `[musicSync watch] "${design.name}" deactivated -- watching its ${design.channelIds.length} channel(s) ` +
            `[${design.channelIds.join(', ')}] for 5s to see if anything keeps driving them`,
        )
        for (const channelId of design.channelIds) {
          this.channelWatch.set(channelId, { until, fromDesignId: id, fromDesignName: design.name })
        }
      }
    }
    this.activeDesignIds = nextActive
    for (const id of nextActive) {
      for (const channelId of this.designs.get(id)?.channelIds ?? []) this.channelWatch.delete(channelId)
    }
    for (const key of this.cycleStartTime.keys()) if (!this.activeDesignIds.has(key)) this.cycleStartTime.delete(key)
    void saveActiveDesignIds(configId, designIds).catch(() => {})
    this.notify()
  }

  isIdlePreview(): boolean {
    return Boolean(this.capture?.withoutAudio) && !this.driveLights
  }

  private takeLightsFromTickers(newlyActiveDesignIds: string[]) {
    if (!this.capture || this.isIdlePreview() || newlyActiveDesignIds.length === 0) return
    bumpReleaseEpoch()
    const source = this.source
    if (source?.kind !== 'local') return
    const channelIds = new Set(newlyActiveDesignIds.flatMap((id) => this.designs.get(id)?.channelIds ?? []))
    const lightIds = [
      ...new Set(
        this.channels
          .filter((c) => channelIds.has(c.channelId))
          .flatMap((c) => (c.lightId !== null ? [c.lightId, ...c.lightIds] : c.lightIds)),
      ),
    ]
    if (lightIds.length === 0) return
    void fetch(`${SERVER_URL}/lights/release?ip=${encodeURIComponent(source.bridgeIp)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lightIds, mode: 'tickersOnly' }),
    })
      .then(async (res) => {
        if (!res.ok) {
          console.warn(`[musicSync] couldn't take lights from scene tickers (HTTP ${res.status})`)
          return
        }
        const { warnings, failures } = (await res.json()) as { warnings?: string[]; failures?: string[] }
        if (failures && failures.length > 0) console.warn('[musicSync] couldn\'t take lights from scene tickers:', failures)
        if (warnings && warnings.length > 0) console.warn('[musicSync] taking lights from scene tickers:', warnings)
      })
      .catch((err) => console.warn('[musicSync] couldn\'t take lights from scene tickers', err))
  }

  setPlaylist(configId: string, playlist: Playlist | null) {
    if (this.configId !== configId) return
    this.playlist = playlist
    if (!playlist || this.playlistStepIndex === null || this.playlistStepIndex >= playlist.steps.length) {
      this.playlistStepIndex = playlist && playlist.steps.length > 0 ? 0 : null
    }
    this.notify()
  }

  setPlaylistRunning(configId: string, running: boolean) {
    if (this.configId !== configId) return
    this.playlistRunning = running
    this.playlistLastAdvanceTime = performance.now()
    this.playlistBeatCount = 0
    this.notify()
  }

  advancePlaylist(configId: string) {
    if (this.configId !== configId) return
    this.doAdvance()
  }

  private doAdvance() {
    const playlist = this.playlist
    const configId = this.configId
    if (!playlist || playlist.steps.length === 0 || !configId) return
    const stepCount = playlist.steps.length
    let nextIndex: number
    if (playlist.order === 'random' && stepCount > 1) {
      do {
        nextIndex = Math.floor(Math.random() * stepCount)
      } while (nextIndex === this.playlistStepIndex)
    } else {
      nextIndex = ((this.playlistStepIndex ?? -1) + 1) % stepCount
    }
    this.playlistStepIndex = nextIndex
    this.playlistLastAdvanceTime = performance.now()
    this.playlistBeatCount = 0
    this.setActiveDesignIds(configId, playlist.steps[nextIndex].designIds)
  }

  private getPlaylistProgress(now: number): number {
    if (!this.playlistRunning || !this.playlist) return 0
    const { mode, seconds, beats } = this.playlist.advance
    if (mode === 'timer') return seconds > 0 ? Math.min(1, (now - this.playlistLastAdvanceTime) / (seconds * 1000)) : 0
    if (mode === 'beat') return beats > 0 ? Math.min(1, this.playlistBeatCount / beats) : 0
    return 0
  }

  private updatePlaylist(now: number, tempo: TempoUpdate) {
    if (!this.playlistRunning || !this.playlist || this.playlist.steps.length === 0) return
    const { mode, seconds, beats, minConfidence } = this.playlist.advance
    if (mode === 'manual') return
    if (mode === 'timer') {
      if (now - this.playlistLastAdvanceTime >= seconds * 1000) this.doAdvance()
      return
    }
    if (tempo.pulse && tempo.confidence >= minConfidence) {
      this.playlistBeatCount++
      if (this.playlistBeatCount >= beats) this.doAdvance()
    }
  }

  private settleCandidate(candidate: TempoCandidate | null, rawPeriodMs: number, rawConfidence: number, matched: boolean, elapsedMs: number): TempoCandidate {
    if (candidate == null) return { periodMs: rawPeriodMs, confidence: matched ? rawConfidence : 0 }
    const periodMs = matched ? stepEnvelope(candidate.periodMs, rawPeriodMs, elapsedMs, TEMPO_PERIOD_SMOOTH_MS, TEMPO_PERIOD_SMOOTH_MS) : candidate.periodMs
    const confidence = stepEnvelope(candidate.confidence, matched ? rawConfidence : 0, elapsedMs, TEMPO_CONFIDENCE_RISE_MS, TEMPO_CONFIDENCE_DECAY_MS)
    return { periodMs, confidence }
  }

  private updateTempo(now: number): TempoUpdate {
    const { minBpm, maxBpm } = this.beatTempoRange
    const raw = estimateBpm(this.lowBandHistory, now, minBpm, maxBpm)
    const prevPeriodMs = this.modernBpmEstimate.periodMs
    const elapsedMs = this.lastTempoUpdateAt == null ? 0 : now - this.lastTempoUpdateAt
    this.lastTempoUpdateAt = now

    if (raw.periodMs != null) {
      if (this.tempoFirstReadingAt == null) this.tempoFirstReadingAt = now

      const relClose = (a: number, b: number) => Math.abs(a - b) / b <= TEMPO_CANDIDATE_MATCH_REL_TOL
      const matchesPrimary = this.primaryCandidate != null && relClose(raw.periodMs, this.primaryCandidate.periodMs)
      const matchesSecondary = !matchesPrimary && this.secondaryCandidate != null && relClose(raw.periodMs, this.secondaryCandidate.periodMs)

      if (!matchesPrimary && !matchesSecondary && (this.primaryCandidate == null || (this.secondaryCandidate?.confidence ?? -1) <= this.primaryCandidate.confidence)) {
        this.secondaryCandidate = { periodMs: raw.periodMs, confidence: raw.confidence }
      } else if (!matchesPrimary && !matchesSecondary) {
        this.primaryCandidate = { periodMs: raw.periodMs, confidence: raw.confidence }
      } else {
        this.primaryCandidate = this.settleCandidate(this.primaryCandidate, raw.periodMs, raw.confidence, matchesPrimary, elapsedMs)
        this.secondaryCandidate = this.settleCandidate(this.secondaryCandidate, raw.periodMs, raw.confidence, matchesSecondary, elapsedMs)
      }

      if (this.secondaryCandidate != null && (this.primaryCandidate == null || this.secondaryCandidate.confidence > this.primaryCandidate.confidence)) {
        ;[this.primaryCandidate, this.secondaryCandidate] = [this.secondaryCandidate, this.primaryCandidate]
      }

      if (this.primaryCandidate != null) {
        const smoothedPeriodMs = clampPeriodMs(this.primaryCandidate.periodMs, minBpm, maxBpm)
        this.modernBpmEstimate = { bpm: 60000 / smoothedPeriodMs, confidence: this.primaryCandidate.confidence, periodMs: smoothedPeriodMs }
      }
    }

    const stabilizing = this.tempoFirstReadingAt == null || now - this.tempoFirstReadingAt < TEMPO_STABILIZE_MS
    const periodMs = this.modernBpmEstimate.periodMs
    let pulse = false
    if (periodMs != null && !stabilizing) {
      const periodChanged = prevPeriodMs == null || Math.abs(periodMs - prevPeriodMs) > 15
      if (this.nextPredictedBeatMs == null || periodChanged) {
        const anchorMs = findRecentPeakTime(this.lowBandHistory, now, periodMs) + periodMs
        if (this.nextPredictedBeatMs != null) {
          this.nextBeatIndex = reanchorBeatIndex(this.nextBeatIndex, this.nextPredictedBeatMs, anchorMs, periodMs)
        }
        this.nextPredictedBeatMs = anchorMs
      }
      while (this.nextPredictedBeatMs <= now) {
        pulse = true
        this.nextPredictedBeatMs += periodMs
        this.nextBeatIndex++
      }
    } else {
      this.nextPredictedBeatMs = null
    }

    const beatInBar = this.nextPredictedBeatMs == null ? null : (((this.nextBeatIndex - 1) % 4) + 4) % 4
    const update: TempoUpdate = { bpm: this.modernBpmEstimate.bpm, confidence: this.modernBpmEstimate.confidence, pulse, stabilizing, beatInBar }
    this.tempoListeners.forEach((l) => l(update))
    return update
  }

  setSource(source: BridgeSource) {
    const changed = this.source !== source
    this.source = source
    if (changed) this.scheduleBandColorRefresh()
  }

  setGradientTargets(configId: string, targets: Map<string, number>) {
    if (this.configId !== configId) return
    this.gradientTargets = targets
    this.gradientTargetsConfigId = configId
    let pruned = false
    for (const lightId of this.gradientPushDebug.keys()) {
      if (!targets.has(lightId)) {
        this.gradientPushDebug.delete(lightId)
        pruned = true
      }
    }
    if (pruned) this.notify()
  }

  setDriveLights(value: boolean) {
    this.driveLights = value
    this.notify()
  }

  setStreamGeneration(configId: string, generation: string | null) {
    if (this.configId !== configId) return
    this.streamGeneration = generation
  }

  setBeatBandRange(range: BeatBandRange) {
    this.beatBandRange = range
    saveBeatBandRange(range)
  }

  setBeatTempoRange(range: BeatTempoRange) {
    this.beatTempoRange = range
    saveBeatTempoRange(range)
  }

  setEditorPreviewMode(enabled: boolean) {
    this.editorPreviewMode = enabled
  }

  private async resyncDriveLights(capture: AudioCapture) {
    const configId = this.configId
    if (this.source?.kind !== 'local' || !configId) return
    const generation = await claimEntertainmentStream(configId).catch(() => null)
    if (this.capture !== capture) return
    this.streamGeneration = generation
    this.setDriveLights(generation !== null)
  }

  private updateOnsetDetector(bandKey: string, band: FrequencyBand, raw: number, now: number, elapsedMs: number) {
    const avg = this.onsetRollingAvg.get(bandKey) ?? 0
    const nextAvg = avg + (raw - avg) * Math.min(1, elapsedMs / 500)
    this.onsetRollingAvg.set(bandKey, nextAvg)
    const threshold = nextAvg * band.onsetThreshold + 0.03
    const lastOnset = this.onsetLastTime.get(bandKey) ?? -Infinity
    if (raw > threshold && now - lastOnset > BEAT_REFRACTORY_MS) this.onsetLastTime.set(bandKey, now)
  }

  private onsetEnvelopeTarget(band: FrequencyBand, bandKey: string, now: number, attackMsForHold: number): number {
    const lastOnset = this.onsetLastTime.get(bandKey) ?? -Infinity
    const holdMs = Math.max(30, attackMsForHold)
    return now - lastOnset < holdMs ? band.onsetPeak : band.onsetFloor
  }

  private stepAutoRange(bandKey: string, raw: number, elapsedMs: number, windowSeconds: number): number {
    const prevMax = this.autoRangeMax.get(bandKey) ?? raw
    const prevMin = this.autoRangeMin.get(bandKey) ?? raw
    const decay = Math.exp(-elapsedMs / Math.max(1, windowSeconds * 1000))
    const max = raw >= prevMax ? raw : prevMax * decay
    const min = raw <= prevMin ? raw : prevMin * decay + (1 - decay)
    this.autoRangeMax.set(bandKey, max)
    this.autoRangeMin.set(bandKey, min)
    const span = max - min
    return span > 0.0001 ? Math.max(0, Math.min(1, (raw - min) / span)) : raw
  }

  private pushWaveHistory(bandKey: string, now: number, value: number) {
    let history = this.waveHistory.get(bandKey)
    if (!history) {
      history = []
      this.waveHistory.set(bandKey, history)
    }
    history.push({ t: now, value })
    const cutoff = now - WAVE_HISTORY_MS
    while (history.length > 2 && history[0].t < cutoff && history[1].t < cutoff) history.shift()
  }

  private sampleWaveHistory(bandKey: string, targetTime: number): number {
    const history = this.waveHistory.get(bandKey)
    if (!history || history.length === 0) return 0
    if (targetTime <= history[0].t) return history[0].value
    const last = history[history.length - 1]
    if (targetTime >= last.t) return last.value
    let lo = 0
    let hi = history.length - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (history[mid].t <= targetTime) lo = mid
      else hi = mid
    }
    const a = history[lo]
    const b = history[hi]
    return b.t > a.t ? a.value + ((b.value - a.value) * (targetTime - a.t)) / (b.t - a.t) : b.value
  }

  private smoothWaveGeometry<T extends WaveGeometry>(ownerId: string, wave: T, now: number): T {
    if (wave.tweenMs <= 0) {
      this.waveSmoothState.delete(ownerId)
      return wave
    }
    const prev = this.waveSmoothState.get(ownerId)
    if (!prev) {
      const seeded = { ...wave, lastT: now }
      this.waveSmoothState.set(ownerId, seeded)
      return wave
    }
    const eased = easeWaveGeometry(prev, wave, now - prev.lastT)
    this.waveSmoothState.set(ownerId, { ...eased, lastT: now })
    return eased
  }

  liveWave(design: WaveLightDesign, now: number): LiveWave {
    const offsets = resolveModulatorOffsets(design.kindModulators, now, this.getCurrentBeatSync())
    const modulated = applyModulatableFields(WAVE_MODULATABLE_FIELDS, design, offsets, resolveModulatorKinds(design.kindModulators))
    const wave = this.smoothWaveGeometry(`${design.id}:wave`, modulated, now)
    const prev = this.waveCycles.get(design.id) ?? { cycles: (now / 1000) * wave.rateHz, lastT: now }
    const cycles = prev.cycles + (Math.max(0, now - prev.lastT) / 1000) * wave.rateHz
    this.waveCycles.set(design.id, { cycles, lastT: now })
    return { wave, pulseTimeMs: (cycles / wave.rateHz) * 1000 }
  }

  sampleLiveWave({ wave, pulseTimeMs }: LiveWave, now: number, position?: { x: number; z: number }): number {
    if (wave.source === 'pulse') return sampleWaveDesign(wave, pulseTimeMs, position)
    const projected = position && waveDelayMs(wave, position)
    const signal = this.sampleWaveHistory(`${wave.id}:${wave.band.id}`, now - (projected?.delayMs ?? 0))
    return shapeWaveSignal(wave, signal, projected?.distance)
  }

  getBandWaveSignal(design: WaveLightDesign, now: number): readonly { t: number; value: number }[] | null {
    const history = this.waveHistory.get(`${design.id}:${design.band.id}`)
    return history && history.length > 0 && now - history[history.length - 1].t < 500 ? history : null
  }

  private stepBand(
    designId: string,
    band: FrequencyBand,
    rack: { sensitivity: number; softness: number },
    spectrum: { full: Uint8Array; harmonic: Uint8Array; percussive: Uint8Array; nyquist: number },
    now: number,
    elapsedMs: number,
  ): { band: FrequencyBand; raw: number; target: number; envelope: number } {
    const bandKey = `${designId}:${band.id}`
    const offsets = resolveModulatorOffsets(band.modulators, now, this.getCurrentBeatSync())
    const modulatedBand = applyModulatableFields(getBandModulatableFields(band), band, offsets)
    const raw = Math.min(
      1,
      bandEnergy(spectrum[band.source], spectrum.nyquist, band.freqLo, band.freqHi, band.shape) * rack.sensitivity * modulatedBand.sensitivity,
    )
    if (band.triggerMode === 'onset') this.updateOnsetDetector(bandKey, modulatedBand, raw, now, elapsedMs)
    const target =
      band.triggerMode === 'continuous' && modulatedBand.autoRangeSeconds > 0
        ? this.stepAutoRange(bandKey, raw, elapsedMs, modulatedBand.autoRangeSeconds)
        : raw
    const { attack, release } = tweenedMs(modulatedBand, rack.softness)
    const envelopeTarget = band.triggerMode === 'onset' ? this.onsetEnvelopeTarget(modulatedBand, bandKey, now, attack) : target
    const envelope = stepEnvelope(this.sharedEnvelopes.get(bandKey) ?? 0, envelopeTarget, elapsedMs, attack, release)
    this.sharedEnvelopes.set(bandKey, envelope)
    return { band: modulatedBand, raw, target, envelope }
  }

  async start() {
    if (this.capture || this.starting) return
    this.starting = true
    this.error = null
    let capture: AudioCapture
    try {
      capture = await captureTabAudio(() => this.stop())
    } catch (err) {
      this.error = err instanceof Error ? err.message : 'Failed to capture audio'
      this.notify()
      return
    } finally {
      this.starting = false
    }
    this.run(capture)
  }

  startWithoutAudio(): boolean {
    if (this.capture || this.starting) return false
    this.error = null
    this.run(createSilentCapture())
    return true
  }

  private run(capture: AudioCapture) {
    this.capture = capture
    void this.resyncDriveLights(capture)
    this.startReleasePolling()
    this.takeLightsFromTickers([...this.activeDesignIds])
    if (this.configId && !capture.withoutAudio) saveMusicSyncPreference({ configId: this.configId })
    this.envelopes.clear()
    this.sharedEnvelopes.clear()
    this.gradientBandLevels.clear()
    this.waveHistory.clear()
    this.onsetRollingAvg.clear()
    this.onsetLastTime.clear()
    this.autoRangeMax.clear()
    this.autoRangeMin.clear()
    this.cycleStartTime.clear()
    this.playlistBeatCount = 0
    this.playlistLastAdvanceTime = performance.now()
    this.lastFrameTime = performance.now()
    this.lowBandHistory = []
    this.modernBpmEstimate = { bpm: null, confidence: 0, periodMs: null }
    this.nextPredictedBeatMs = null
    this.primaryCandidate = null
    this.secondaryCandidate = null
    this.lastTempoUpdateAt = null
    this.tempoFirstReadingAt = null
    const data = new Uint8Array(capture.analyser.frequencyBinCount) as Uint8Array<ArrayBuffer>
    const nyquist = capture.analyser.context.sampleRate / 2
    this.hpssBuffer = createHpssRingBuffer(data.length)

    const loop = (now: number) => {
      if (this.capture !== capture) return
      capture.analyser.getByteFrequencyData(data)
      this.frameListeners.forEach((l) => l(data, nyquist))

      const elapsedMs = now - this.lastFrameTime
      this.lastFrameTime = now

      const activeDesigns = [...this.activeDesignIds]
        .map((id) => this.designs.get(id))
        .filter((d): d is LightDesign => Boolean(d))

      for (const design of activeDesigns) {
        if ((design.kind === 'fade' || design.kind === 'strobe') && !this.cycleStartTime.has(design.id)) {
          this.cycleStartTime.set(design.id, now)
        }
      }

      const needsHpss = activeDesigns.some(
        (d) =>
          (d.kind === 'audio' && d.bands.some((b) => b.source !== 'full')) ||
          (d.kind === 'wave' && waveUsesBand(d) && d.band.source !== 'full') ||
          (d.kind === 'gradient' && d.bandReactive && d.bands.some((b) => b.driver === 'music' && b.source !== 'full')),
      )
      let hpss: { harmonic: Uint8Array; percussive: Uint8Array } | null = null
      if (needsHpss && this.hpssBuffer) {
        pushHpssFrame(this.hpssBuffer, data)
        hpss = computeHpss(this.hpssBuffer)
      }

      const spectrum = { full: data, harmonic: hpss?.harmonic ?? data, percussive: hpss?.percussive ?? data, nyquist }
      const channelTargetByBandKey = new Map<string, number>()
      const bandEnvelopeUpdates: BandEnvelopeUpdate[] = []
      for (const design of activeDesigns) {
        if (design.kind === 'wave' && waveUsesBand(design)) {
          const measured = this.stepBand(design.id, design.band, { sensitivity: 1, softness: 0 }, spectrum, now, elapsedMs)
          const signal = applySharpness(measured.envelope, measured.band.sharpness)
          this.pushWaveHistory(`${design.id}:${design.band.id}`, now, signal)
          const label = isKindFieldModulated(design, 'wave:source') ? design.band.label : design.name
          bandEnvelopeUpdates.push({ designId: design.id, bandId: design.band.id, label, pure: measured.raw, modified: signal })
        }
        if (design.kind === 'gradient' && design.bandReactive) {
          for (const [index, band] of design.bands.entries()) {
            if (band.driver !== 'music') continue
            const measured = this.stepBand(design.id, band, { sensitivity: 1, softness: 0 }, spectrum, now, elapsedMs)
            const level = applySharpness(measured.envelope, measured.band.sharpness)
            this.gradientBandLevels.set(`${design.id}:${band.id}`, level)
            bandEnvelopeUpdates.push({ designId: design.id, bandId: band.id, label: gradientDriverLabel(index), pure: measured.raw, modified: level, color: design.colors[index] })
          }
        }
        if (design.kind !== 'audio') continue
        const modOffsets = resolveModulatorOffsets(design.modulators, now, this.getCurrentBeatSync())
        const rack = {
          sensitivity: applyModulator(modOffsets, 'design:sensitivity', design.sensitivity),
          softness: applyModulator(modOffsets, 'design:softness', design.softness),
        }
        const designSharpness = applyModulator(modOffsets, 'design:sharpness', design.sharpness)
        for (const band of design.bands) {
          const measured = this.stepBand(design.id, band, rack, spectrum, now, elapsedMs)
          channelTargetByBandKey.set(`${design.id}:${band.id}`, measured.target)
          bandEnvelopeUpdates.push({
            designId: design.id,
            bandId: band.id,
            label: band.label,
            pure: measured.raw,
            modified: applySharpness(applySharpness(measured.envelope, measured.band.sharpness), designSharpness),
          })
        }
      }

      const lowBandEnergy = bandEnergy(data, nyquist, this.beatBandRange.freqLo, this.beatBandRange.freqHi)
      this.lowBandHistory.push({ t: now, energy: lowBandEnergy })
      const historyCutoff = now - BPM_HISTORY_MS
      while (this.lowBandHistory.length > 0 && this.lowBandHistory[0].t < historyCutoff) this.lowBandHistory.shift()

      if (now - this.lastPushTime >= PUSH_INTERVAL_MS) {
        this.lastPushTime = now
        const tempo = this.updateTempo(now)
        this.updatePlaylist(now, tempo)
        this.playlistProgressListeners.forEach((l) => l(this.getPlaylistProgress(now), this.playlistStepIndex))
        const channelColorByChannelId = new Map<number, ChannelPreviewUpdate>()
        for (const design of activeDesigns) {
          if (design.kind === 'audio') {
            for (const mapping of design.channelMappings) {
              channelColorByChannelId.set(mapping.channelId, this.resolveChannelColor(design, mapping, channelTargetByBandKey, elapsedMs, now))
            }
          } else if (design.kind === 'static') {
            const beat = this.getCurrentBeatSync()
            const brightness = applyModulator(resolveModulatorOffsets(design.modulators, now, beat), 'design:brightness', design.brightness)
            const { r, g, b } = design.color
            this.resolvedBandColors.set(`${design.id}:level`, { r, g, b })
            bandEnvelopeUpdates.push({ designId: design.id, bandId: 'level', label: design.name, pure: 1, modified: 1 })
            for (const channelId of design.channelIds) {
              channelColorByChannelId.set(channelId, {
                channelId,
                r: clamp255(r * brightness),
                g: clamp255(g * brightness),
                b: clamp255(b * brightness),
              })
            }
          } else if (design.kind === 'fade') {
            const beat = this.getCurrentBeatSync()
            const brightness = applyModulator(resolveModulatorOffsets(design.modulators, now, beat), 'design:brightness', design.brightness)
            const kindOffsets = resolveModulatorOffsets(design.kindModulators, now, beat)
            const modulated = applyModulatableFields(FADE_MODULATABLE_FIELDS, design, kindOffsets)
            const startedAt = this.cycleStartTime.get(design.id) ?? now
            const startColors = this.resolveColorSourceList(design.startColorSource, `${design.id}:startColor`)
            const endColors = this.resolveColorSourceList(design.endColorSource, `${design.id}:endColor`)
            const color = resolveFadeColor(modulated, now - startedAt, startColors, endColors)
            this.resolvedBandColors.set(`${design.id}:level`, { r: Math.round(color.r), g: Math.round(color.g), b: Math.round(color.b) })
            bandEnvelopeUpdates.push({ designId: design.id, bandId: 'level', label: design.name, pure: color.t, modified: color.t })
            for (const channelId of design.channelIds) {
              channelColorByChannelId.set(channelId, {
                channelId,
                r: clamp255(color.r * brightness),
                g: clamp255(color.g * brightness),
                b: clamp255(color.b * brightness),
              })
            }
          } else if (design.kind === 'strobe') {
            const beat = this.getCurrentBeatSync()
            const brightness = applyModulator(resolveModulatorOffsets(design.modulators, now, beat), 'design:brightness', design.brightness)
            const kindOffsets = resolveModulatorOffsets(design.kindModulators, now, beat)
            const modulated = applyModulatableFields(STROBE_MODULATABLE_FIELDS, design, kindOffsets)
            const startedAt = this.cycleStartTime.get(design.id) ?? now
            const flashColors = this.resolveColorSourceList(design.colorSource, `${design.id}:color`)
            const color = resolveStrobeColor(modulated, now - startedAt, flashColors)
            this.resolvedBandColors.set(`${design.id}:level`, { r: Math.round(color.r), g: Math.round(color.g), b: Math.round(color.b) })
            bandEnvelopeUpdates.push({ designId: design.id, bandId: 'level', label: design.name, pure: color.t, modified: color.t })
            for (const channelId of design.channelIds) {
              channelColorByChannelId.set(channelId, {
                channelId,
                r: clamp255(color.r * brightness),
                g: clamp255(color.g * brightness),
                b: clamp255(color.b * brightness),
              })
            }
          } else if (design.kind === 'gradient') {
            const isRotationBeat = tempo.pulse && (this.nextBeatIndex - 1) % design.rotationEveryBeats === 0
            this.stepGradientRotation(design, now, isRotationBeat && tempo.confidence >= design.rotationMinConfidence)
            const liveColors = this.liveGradientColors(design, now)
            const previewColor = rgbToObj(averageRgb(liveColors.map((c) => [c.r, c.g, c.b])))
            const gradient = { colors: liveColors, smooth: isSmoothStyle(design.style) }
            const gradientReady = new Set(this.gradientReadyChannelIds(design))
            this.resolvedBandColors.set(`${design.id}:level`, previewColor)
            if (!gradientUsesMusic(design)) {
              bandEnvelopeUpdates.push({ designId: design.id, bandId: 'level', label: design.name, pure: 1, modified: 1 })
            }
            for (const channelId of design.channelIds) {
              channelColorByChannelId.set(channelId, { channelId, ...previewColor, gradient: gradientReady.has(channelId) ? gradient : undefined })
            }
          } else {
            const beat = this.getCurrentBeatSync()
            const brightness = applyModulator(resolveModulatorOffsets(design.modulators, now, beat), 'design:brightness', design.brightness)
            const live = this.liveWave(design, now)
            const colors = this.resolveColorSourceList(design.colorSource, `${design.id}:color`)
            if (waveUsesBand(design)) this.resolvedBandColors.set(`${design.id}:${design.band.id}`, colors[0])
            if (design.source === 'pulse' || isKindFieldModulated(design, 'wave:source')) {
              this.resolvedBandColors.set(`${design.id}:level`, colors[0])
              const signal = this.sampleLiveWave(live, now)
              bandEnvelopeUpdates.push({ designId: design.id, bandId: 'level', label: design.name, pure: signal, modified: signal })
            }
            for (const channelId of design.channelIds) {
              const position = this.channelPositionById.get(channelId)
              const value = this.sampleLiveWave(live, now, position)
              const { r, g, b } = position ? resolveWaveColor(live.wave, waveDelayMs(live.wave, position).distance, colors) : colors[0]
              channelColorByChannelId.set(channelId, {
                channelId,
                r: clamp255(r * value * brightness),
                g: clamp255(g * value * brightness),
                b: clamp255(b * value * brightness),
              })
            }
          }
        }
        const gradientDrivenChannelIds = this.gradientDrivenChannelIds(activeDesigns)

        if (this.editorPreviewMode || this.driveLights) {
          for (const channel of this.channels) {
            if (channelColorByChannelId.has(channel.channelId)) continue
            if (!this.editorPreviewMode && !this.channelIdsClaimedByAnyDesign.has(channel.channelId)) continue
            channelColorByChannelId.set(channel.channelId, { channelId: channel.channelId, r: 0, g: 0, b: 0 })
          }
        }
        if (this.channelWatch.size > 0) {
          for (const [channelId, watch] of [...this.channelWatch]) {
            if (now > watch.until) {
              this.channelWatch.delete(channelId)
              continue
            }
            if (gradientDrivenChannelIds.has(channelId)) continue
            const resolved = channelColorByChannelId.get(channelId)
            if (!resolved || (resolved.r === 0 && resolved.g === 0 && resolved.b === 0)) continue
            const stillClaimedByActiveDesign = activeDesigns.find((d) => d.channelIds.includes(channelId))
            console.warn(
              `[musicSync watch] channel ${channelId} (from deactivated "${watch.fromDesignName}") is still ` +
                `non-black this tick: ${JSON.stringify(resolved)}. driveLights=${this.driveLights} ` +
                `editorPreviewMode=${this.editorPreviewMode} claimedByAnyDesign=${this.channelIdsClaimedByAnyDesign.has(channelId)} ` +
                `stillClaimedByActiveDesign=${stillClaimedByActiveDesign ? `"${stillClaimedByActiveDesign.name}"` : 'none'} ` +
                `inGradientDrivenSet=${gradientDrivenChannelIds.has(channelId)}`,
            )
          }
        }
        const channelColors = [...channelColorByChannelId.values()]
        this.channelPreviewListeners.forEach((l) => l(channelColors))
        this.bandEnvelopeListeners.forEach((l) => l(bandEnvelopeUpdates))

        const dueForNetworkBroadcast = now - this.lastMusicBackgroundBroadcastAt >= MUSIC_BACKGROUND_BROADCAST_INTERVAL_MS
        let rippleGridForBroadcast: RipplePoint[] | undefined

        if (this.rippleListeners.size > 0 || dueForNetworkBroadcast) {
          const waveDesign = activeDesigns.find((d): d is WaveLightDesign => d.kind === 'wave')
          const live = waveDesign && this.liveWave(waveDesign, now)
          const gridSteps = live?.wave.gridSteps ?? RIPPLE_GRID_STEPS
          let sampleAt: ((gx: number, gz: number) => number) | null = null
          let colorAt: (gx: number, gz: number) => { r: number; g: number; b: number } = () => ({ r: 255, g: 255, b: 255 })
          if (waveDesign && live) {
            const colors = this.resolveColorSourceList(waveDesign.colorSource, `${waveDesign.id}:color`)
            sampleAt = (gx, gz) => this.sampleLiveWave(live, now, { x: gx, z: gz })
            colorAt = (gx, gz) => (colors.length > 1 ? resolveWaveColor(live.wave, waveDelayMs(live.wave, { x: gx, z: gz }).distance, colors) : colors[0])
          }
          if (sampleAt) {
            const grid: RipplePoint[] = []
            for (let gi = 0; gi < gridSteps; gi++) {
              const gx = -1 + (2 * gi + 1) / gridSteps
              for (let gj = 0; gj < gridSteps; gj++) {
                const gz = -1 + (2 * gj + 1) / gridSteps
                const { r, g, b } = colorAt(gx, gz)
                grid.push({ value: sampleAt(gx, gz), r, g, b })
              }
            }
            this.rippleListeners.forEach((l) => l(grid))
            if (dueForNetworkBroadcast) rippleGridForBroadcast = grid.map((p) => ({ ...p, value: Math.round(p.value * 100) / 100 }))
          } else {
            this.rippleListeners.forEach((l) => l([]))
          }
        }

        let musicBackgroundForBroadcast: MusicBackgroundUpdate | undefined
        if (dueForNetworkBroadcast) {
          this.lastMusicBackgroundBroadcastAt = now
          const bands = bandEnvelopeUpdates.map((b) => {
            const color = b.color ?? this.getResolvedBandColor(b.designId, b.bandId) ?? { r: 160, g: 160, b: 160 }
            return { ...color, modified: Math.max(0, Math.min(1, b.modified)) }
          })
          musicBackgroundForBroadcast = {
            bands: bands.length > 0 ? bands : undefined,
            ripple: rippleGridForBroadcast && rippleGridForBroadcast.length > 0 ? rippleGridForBroadcast : undefined,
            frame: data.length > 0 ? { data: downsampleFrame(data, 64), nyquist } : undefined,
          }
        }

        const dtlsChannelColors = channelColors
          .filter((c) => !gradientDrivenChannelIds.has(c.channelId))
          .map(({ channelId, r, g, b }) => ({ channelId, r, g, b }))
        if (this.releasedForGeneration !== this.streamGeneration) {
          this.releasedForGeneration = this.streamGeneration
          this.releasedChannelIds.clear()
        }
        const channelIdsToRelease = [...gradientDrivenChannelIds].filter((id) => !this.releasedChannelIds.has(id))

        if (
          this.driveLights &&
          this.configId &&
          this.streamGeneration &&
          (dtlsChannelColors.length > 0 || channelIdsToRelease.length > 0) &&
          now >= this.setBackoffUntilMs &&
          !this.settingChannels
        ) {
          const configId = this.configId
          const generation = this.streamGeneration
          const lightUpdates: LightPreviewUpdate[] = []
          for (const { channelId, r, g, b } of channelColors) {
            const lightId = this.channels.find((c) => c.channelId === channelId)?.lightId
            if (lightId) {
              const [x, y] = rgbToXy(r, g, b)
              const brightness = Math.round(Math.max(r, g, b) / 2.55)
              lightUpdates.push({ lightId, x, y, brightness })
            }
          }
          this.settingChannels = true
          for (const { channelId } of dtlsChannelColors) this.releasedChannelIds.delete(channelId)
          void setLiveChannels(configId, dtlsChannelColors, generation, lightUpdates, musicBackgroundForBroadcast, channelIdsToRelease)
            .then(() => {
              if (this.capture !== capture) return
              if (this.releasedForGeneration === generation) {
                for (const channelId of channelIdsToRelease) this.releasedChannelIds.add(channelId)
              }
              this.consecutiveSetFailures = 0
              if (this.error) {
                this.error = null
                this.notify()
              }
            })
            .catch((err) => {
              if (this.capture !== capture) return
              if (isReleasedError(err)) {
                this.driveLights = false
                this.streamGeneration = null
                this.pendingReleasedConfigId = this.configId
                this.notify()
                void this.pollReleases()
                return
              }
              if (err instanceof Error && err.message.includes('No active stream')) {
                this.driveLights = false
                this.error = 'Entertainment session ended unexpectedly -- click Start streaming again.'
                this.notify()
                return
              }
              if (err instanceof Error && err.message.includes('Superseded by a newer capture')) {
                this.driveLights = false
                this.streamGeneration = null
                this.error = 'Another capture is now driving this area’s lights -- click Start streaming again to take over.'
                this.notify()
                return
              }
              this.consecutiveSetFailures++
              if (this.consecutiveSetFailures >= SET_FAILURE_THRESHOLD) {
                this.setBackoffUntilMs = now + SET_BACKOFF_MS
                this.consecutiveSetFailures = 0
              }
            })
            .finally(() => {
              this.settingChannels = false
            })
          if (lightUpdates.length > 0) this.lightPreviewListeners.forEach((l) => l(lightUpdates))
        }

        if (this.canPushGradients()) {
          this.pushGradientWave(now, activeDesigns)
          this.pushGradientDesigns(now, activeDesigns)
        }
      }

      this.rafId = requestAnimationFrame(loop)
    }
    this.rafId = requestAnimationFrame(loop)
    this.notify()
  }

  private resolveChannelColor(
    design: AudioLightDesign,
    mapping: ChannelMapping,
    channelTargetByBandKey: Map<string, number>,
    elapsedMs: number,
    now: number,
  ): ChannelPreviewUpdate {
    let r = 0
    let g = 0
    let b = 0
    const beat = this.getCurrentBeatSync()
    const designModOffsets = resolveModulatorOffsets(design.modulators, now, beat)
    const brightness = applyModulator(designModOffsets, 'design:brightness', design.brightness)
    const designSoftness = applyModulator(designModOffsets, 'design:softness', design.softness)
    const designSharpness = applyModulator(designModOffsets, 'design:sharpness', design.sharpness)
    for (const bandId of mapping.bandIds) {
      const band = design.bands.find((b2) => b2.id === bandId)
      if (!band) continue
      const bandKey = `${design.id}:${bandId}`
      const base = this.resolvedBandColors.get(bandKey) ?? { r: 255, g: 255, b: 255 }
      const bandModOffsets = resolveModulatorOffsets(band.modulators, now, beat)
      const modulatedBand = applyModulatableFields(getBandModulatableFields(band), band, bandModOffsets)

      const key = `${mapping.channelId}:${bandKey}`
      const prev = this.envelopes.get(key) ?? 0
      const { attack, release } = tweenedMs(modulatedBand, designSoftness)
      const target = band.triggerMode === 'onset' ? this.onsetEnvelopeTarget(modulatedBand, bandKey, now, attack) : (channelTargetByBandKey.get(bandKey) ?? 0)
      const next = stepEnvelope(prev, target, elapsedMs, attack, release)
      this.envelopes.set(key, next)
      const envelopeValue = applySharpness(applySharpness(next, modulatedBand.sharpness), designSharpness)

      const scaled = envelopeValue * modulatedBand.sensitivity * brightness
      r += base.r * scaled
      g += base.g * scaled
      b += base.b * scaled
    }
    return { channelId: mapping.channelId, r: clamp255(r), g: clamp255(g), b: clamp255(b) }
  }

  private findWaveForChannel(channelId: number, activeDesigns: LightDesign[]): WaveLightDesign | null {
    return activeDesigns.find((d): d is WaveLightDesign => d.kind === 'wave' && d.channelIds.includes(channelId)) ?? null
  }

  private gradientDrivenChannelIds(activeDesigns: LightDesign[]): Set<number> {
    const result = new Set<number>()
    for (const lightId of this.gradientTargets.keys()) {
      for (const channel of this.channels) {
        if (channel.lightId === lightId && this.findWaveForChannel(channel.channelId, activeDesigns)) {
          result.add(channel.channelId)
        }
      }
    }
    for (const design of activeDesigns) {
      if (design.kind !== 'gradient') continue
      for (const channelId of this.gradientReadyChannelIds(design)) result.add(channelId)
    }
    return result
  }

  private gradientReadyChannelIds(design: GradientLightDesign): number[] {
    if (this.gradientTargetsConfigId !== this.configId) return design.channelIds
    return design.channelIds.filter((channelId) => {
      const lightId = this.channels.find((c) => c.channelId === channelId)?.lightId
      return Boolean(lightId && this.gradientTargets.has(lightId))
    })
  }

  private canPushGradients(): boolean {
    return this.driveLights || this.source?.kind === 'remote'
  }

  private enqueueGradientSend(lightId: string, points: { color: { xy: { x: number; y: number } } }[], mode: string): void {
    const source = this.source
    if (!source) return
    this.gradientPendingSends.set(lightId, { points, mode })
    if (this.gradientSendScheduled.has(lightId)) return
    this.gradientSendScheduled.add(lightId)
    this.gradientSendQueue = this.gradientSendQueue
      .then(() => {
        const pending = this.gradientPendingSends.get(lightId)
        this.gradientSendScheduled.delete(lightId)
        this.gradientPendingSends.delete(lightId)
        if (!pending || !this.canPushGradients()) return undefined
        this.gradientPushDebug.set(lightId, {
          lightId,
          points: pending.points.map((p) => p.color.xy),
          sentAt: Date.now(),
          lastError: this.gradientPushDebug.get(lightId)?.lastError ?? null,
        })
        this.notify()
        this.gradientInFlightLightId = lightId
        return setLightGradient(source, lightId, pending.points, pending.mode, { releaseSeq: this.releaseSeq })
      })
      .then(() => {
        const entry = this.gradientPushDebug.get(lightId)
        if (entry) entry.lastError = null
        this.notify()
      })
      .catch((err) => {
        if (isReleasedError(err)) {
          void this.pollReleases()
          return
        }
        const entry = this.gradientPushDebug.get(lightId)
        if (entry) entry.lastError = err instanceof Error ? err.message : 'Failed to set gradient'
        this.notify()
      })
      .finally(() => {
        if (this.gradientInFlightLightId === lightId) this.gradientInFlightLightId = null
      })
  }

  private pushGradientWave(now: number, activeDesigns: LightDesign[]) {
    const source = this.source
    if (this.gradientTargets.size === 0 || !source) return
    if (now - this.lastGradientPushTime < GRADIENT_PUSH_INTERVAL_MS) return
    this.lastGradientPushTime = now

    for (const [lightId, pointsCapable] of this.gradientTargets) {
      const design = this.channels
        .filter((c) => c.lightId === lightId)
        .map((c) => this.findWaveForChannel(c.channelId, activeDesigns))
        .find((d) => d !== null)
      if (!design) continue

      const live = this.liveWave(design, now)
      const colors = this.resolveColorSourceList(design.colorSource, `${design.id}:color`)
      const brightness = applyModulator(resolveModulatorOffsets(design.modulators, now, this.getCurrentBeatSync()), 'design:brightness', design.brightness)

      const count = Math.max(2, Math.min(5, pointsCapable))
      const angleRad = live.wave.waveForm === 'radial' ? 0 : (live.wave.angleDeg * Math.PI) / 180
      const points = Array.from({ length: count }, (_, i) => {
        const syntheticPos = -1 + (2 * i) / (count - 1)
        const position = { x: syntheticPos * Math.cos(angleRad), y: 0, z: syntheticPos * Math.sin(angleRad) }
        const envelope = this.sampleLiveWave(live, now, position) * brightness
        const color = colors.length > 1 ? resolveWaveColor(live.wave, waveDelayMs(live.wave, position).distance, colors) : colors[0]
        const [x, y] = rgbToXy(clamp255(color.r * envelope), clamp255(color.g * envelope), clamp255(color.b * envelope))
        return { color: { xy: { x, y } } }
      })
      this.enqueueGradientSend(lightId, points, 'interpolated_palette')
    }
  }

  private liveGradient(design: GradientLightDesign, now: number): GradientLightDesign {
    const offsets = resolveModulatorOffsets(design.kindModulators, now, this.getCurrentBeatSync())
    return applyModulatableFields(GRADIENT_MODULATABLE_FIELDS, design, offsets, resolveModulatorKinds(design.kindModulators))
  }

  private stepGradientRotation(design: GradientLightDesign, now: number, onBeat: boolean) {
    const live = this.liveGradient(design, now)
    const previous = this.gradientRotation.get(design.id) ?? { step: 0, at: now }
    const moved = live.rotationMode === 'timer' ? (now - previous.at) / live.rotationEveryMs : live.rotationMode === 'beat' && onBeat ? 1 : 0
    const signed = live.rotationDirection === 'backward' ? -moved : moved
    this.gradientRotation.set(design.id, { step: (previous.step + signed) % live.colors.length, at: now })
  }

  private liveGradientColors(source: GradientLightDesign, now: number): RgbColor[] {
    const design = this.liveGradient(source, now)
    const inOrder = <T>(items: T[]): T[] => (design.reversed ? [...items].reverse() : items)
    const base = inOrder(design.colors)
    const n = base.length
    let rotated = base
    if (design.rotationMode !== 'off' && n > 1) {
      const step = Math.floor(this.gradientRotation.get(design.id)?.step ?? 0)
      const offset = ((step % n) + n) % n
      rotated = [...base.slice(offset), ...base.slice(0, offset)]
    }
    if (!design.bandReactive) return rotated
    const bands = inOrder(design.bands)
    return rotated.map((color, i) => {
      const band = bands[i]
      if (!band || band.driver === 'fixed') return color
      const key = `${design.id}:${band.id}`
      const targets = this.resolveColorSourceList(band.colorSource, key)
      if (band.driver === 'music') return lerpColor(color, targets[0], this.gradientBandLevels.get(key) ?? 0)
      const colors = band.colorSource.kind === 'multi' ? [color, ...targets] : [color]
      const fade = { startColorSource: band.colorSource, startBrightness: 1, endBrightness: 1, durationMs: band.fadeMs, reverse: band.fadeBack }
      return resolveFadeColor(fade, now, colors, targets)
    })
  }

  private pushGradientDesigns(now: number, activeDesigns: LightDesign[]) {
    const source = this.source
    if (!source) return
    if (now - this.lastGradientDesignPushTime < GRADIENT_PUSH_INTERVAL_MS) return
    this.lastGradientDesignPushTime = now

    for (const design of activeDesigns) {
      if (design.kind !== 'gradient') continue
      const points = compensateRandomPixelatedOrder(this.liveGradientColors(design, now), design.style).map((color) => {
        const [x, y] = rgbToXy(color.r, color.g, color.b)
        return { color: { xy: { x, y } } }
      })

      for (const channelId of this.gradientReadyChannelIds(design)) {
        const lightId = this.channels.find((c) => c.channelId === channelId)?.lightId
        if (!lightId) continue
        this.enqueueGradientSend(lightId, points, GRADIENT_STYLES[design.style].apiMode)
      }
    }
  }

  async yieldLights(lightIds: string[], knownSeq?: number): Promise<string[]> {
    const caughtUp = knownSeq !== undefined && (await this.catchUpReleases(knownSeq))
    return this.applyRelease(lightIds, caughtUp ? knownSeq : undefined)
  }

  private async catchUpReleases(knownSeq: number): Promise<boolean> {
    const capture = this.capture
    for (let attempt = 0; attempt < 3; attempt++) {
      if (!capture || this.capture !== capture) return false
      if (this.releaseSeq !== null && knownSeq <= this.releaseSeq + 1) return true
      await (this.releasePoll ?? this.pollReleases())
    }
    return this.capture === capture && this.releaseSeq !== null && knownSeq <= this.releaseSeq + 1
  }

  private async applyRelease(lightIds: string[], knownSeq?: number): Promise<string[]> {
    let yielded: string[] = []
    try {
      if (knownSeq !== undefined && this.capture) this.releaseSeq = Math.max(this.releaseSeq ?? 0, knownSeq)
      const wanted = new Set(lightIds)
      yielded = this.yieldDesignsForLights(wanted)
      await this.dropGradientSendsForLights(wanted)
      this.notify()
    } catch (err) {
      console.error('[musicSync] yieldLights failed', err)
    }
    return yielded
  }

  private yieldDesignsForLights(wanted: Set<string>): string[] {
    const configId = this.configId
    if (!this.capture || this.isIdlePreview() || !configId || wanted.size === 0) return []
    const channelIds = new Set(
      this.channels
        .filter((c) => (c.lightId !== null && wanted.has(c.lightId)) || c.lightIds.some((id) => wanted.has(id)))
        .map((c) => c.channelId),
    )
    if (channelIds.size === 0) return []
    this.releaseHandover = {
      configId,
      count: (this.releaseHandover?.count ?? 0) + 1,
    }
    const yielded = [...this.activeDesignIds].filter((id) => this.designs.get(id)?.channelIds.some((ch) => channelIds.has(ch)))
    const wasDriving = this.driveLights
    this.driveLights = false
    this.streamGeneration = null
    if (this.playlistRunning) this.setPlaylistRunning(configId, false)
    else if (wasDriving) this.notify()
    if (yielded.length === 0) return []
    this.setActiveDesignIds(configId, [...this.activeDesignIds].filter((id) => !yielded.includes(id)))
    return yielded
  }

  private async dropGradientSendsForLights(wanted: Set<string>): Promise<void> {
    for (const lightId of wanted) this.gradientPendingSends.delete(lightId)
    if (this.gradientInFlightLightId === null || !wanted.has(this.gradientInFlightLightId)) return
    let drainTimer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([
      this.gradientSendQueue,
      new Promise<void>((resolve) => {
        drainTimer = setTimeout(resolve, YIELD_SEND_DRAIN_TIMEOUT_MS)
      }),
    ])
    clearTimeout(drainTimer)
  }

  private startReleasePolling() {
    if (this.releasePollTimer !== null) clearInterval(this.releasePollTimer)
    this.releaseSeq = null
    void this.pollReleases()
    this.releasePollTimer = setInterval(() => void this.pollReleases(), RELEASE_POLL_INTERVAL_MS)
  }

  private stopReleasePolling() {
    if (this.releasePollTimer !== null) clearInterval(this.releasePollTimer)
    this.releasePollTimer = null
    this.releaseSeq = null
  }

  private pollReleases(): Promise<void> {
    if (!this.capture) return Promise.resolve()
    if (this.releasePoll) {
      this.releasePollQueued = true
      return this.releasePoll
    }
    const poll = this.runReleasePoll().finally(() => {
      this.releasePoll = null
      if (this.releasePollQueued) {
        this.releasePollQueued = false
        void this.pollReleases()
      }
    })
    this.releasePoll = poll
    return poll
  }

  private async runReleasePoll(): Promise<void> {
    const capture = this.capture
    if (!capture) return
    try {
      const since = this.releaseSeq
      const res = await fetch(
        since === null ? `${SERVER_URL}/entertainment/releases` : `${SERVER_URL}/entertainment/releases?since=${since}`,
      )
      if (!res.ok || this.capture !== capture) return
      const { seq, releases } = (await res.json()) as { seq?: number; releases?: { seq: number; lightIds?: string[] }[] }
      if (this.capture !== capture || typeof seq !== 'number') return
      if (since === null) {
        this.releaseSeq = Math.max(this.releaseSeq ?? 0, seq)
        return
      }
      if (seq < since) {
        if (this.releaseSeq === since) this.releaseSeq = seq
        return
      }
      const released = (releases ?? []).flatMap((r) => r.lightIds ?? [])
      const handoverBefore = this.releaseHandover?.count ?? 0
      if (released.length > 0) await this.applyRelease(released, seq)
      else this.releaseSeq = Math.max(this.releaseSeq ?? 0, seq)
      const pendingConfigId = this.pendingReleasedConfigId
      if ((releases ?? []).length > 0 && pendingConfigId && this.capture === capture) {
        this.pendingReleasedConfigId = null
        if ((this.releaseHandover?.count ?? 0) === handoverBefore) {
          this.releaseHandover = { configId: pendingConfigId, count: handoverBefore + 1 }
          this.notify()
        }
      }
    } catch {
    }
  }

  stop() {
    cancelAnimationFrame(this.rafId)
    if (!this.capture?.withoutAudio) saveMusicSyncPreference(null)
    this.capture?.stop()
    this.capture = null
    this.stopReleasePolling()
    this.driveLights = false
    this.streamGeneration = null
    this.pendingReleasedConfigId = null
    this.notify()
  }
}

function rgbToObj([r, g, b]: [number, number, number]): { r: number; g: number; b: number } {
  return { r, g, b }
}

export const musicSyncEngine = new MusicSyncEngine()

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    musicSyncEngine.stop()
  })
}
