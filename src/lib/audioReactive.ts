import { GRADIENT_STYLES, type GradientStyle } from './gradientStyles'

export interface ColorSourceFixed {
  kind: 'fixed'
  color: { r: number; g: number; b: number }
}

export interface ColorSourceScene {
  kind: 'scene'
  sceneId: string
  sceneName: string
}

export interface ColorSourceMulti {
  kind: 'multi'
  colors: { r: number; g: number; b: number }[]
}

export type ColorSource = ColorSourceFixed | ColorSourceScene | ColorSourceMulti

export const MULTI_COLOR_MAX = 12

export type TweenMode = 'in' | 'out' | 'in-out' | 'none'

export type TriggerMode = 'continuous' | 'onset'

export type BandShape = 'flat' | 'ramp-up' | 'ramp-down' | 'hull'

export type BandSource = 'full' | 'harmonic' | 'percussive'

export interface FrequencyBand {
  id: string
  label: string
  freqLo: number
  freqHi: number
  shape: BandShape
  source: BandSource
  colorSource: ColorSource
  attackMs: number
  releaseMs: number
  tweenMode: TweenMode
  triggerMode: TriggerMode
  onsetPeak: number
  onsetFloor: number
  onsetThreshold: number
  sharpness: number
  autoRangeSeconds: number
  sensitivity: number
  modulators: Modulator[]
}

export interface ChannelMapping {
  channelId: number
  lightId: string | null
  bandIds: string[]
}

export interface WaveGeometry {
  angleDeg: number
  speed: number
  invert: boolean
  waveForm: 'linear' | 'radial'
  originX: number
  originZ: number
  dutyCycle: number
  decay: number
  tweenMs: number
  depth: number
  gridSteps: number
}

export const BEAT_INTERVALS = [8, 4, 2, 1] as const
export type BeatInterval = (typeof BEAT_INTERVALS)[number]

export function reanchorBeatIndex(beatIndex: number, prevAnchorMs: number, anchorMs: number, periodMs: number): number {
  return beatIndex + Math.round((anchorMs - prevAnchorMs) / periodMs)
}

export function beatIndexForDownbeat(tapMs: number, anchorMs: number, periodMs: number): number {
  return Math.max(0, Math.round((anchorMs - tapMs) / periodMs))
}

export function formatBeatInterval(everyBeats: BeatInterval): string {
  return `1/${everyBeats} beat`
}

export type ModulatorShape = 'sine' | 'sawtooth' | 'random-steps' | 'stutter'

export interface Modulator {
  id: string
  target: string
  shape: ModulatorShape
  rateHz: number
  depth: number
  bias?: number
  phaseShift?: number
  pulseWidth?: number
  enabled: boolean
  syncToBeat: boolean
  syncEveryBeats?: BeatInterval
  syncToBeatMinConfidence?: number
  modulationKind?: ModulationKind
}

export const MODULATOR_SHAPE_LABELS: Record<ModulatorShape, string> = {
  sine: 'Rolling (sine)',
  sawtooth: 'Jigsaw (sawtooth)',
  'random-steps': 'Random steps',
  stutter: 'Stutter (gate)',
}

export type LightDesignKind = 'audio' | 'static' | 'fade' | 'strobe' | 'wave' | 'gradient'

interface LightDesignCommon {
  id: string
  name: string
  channelIds: number[]
  brightness: number
  modulators: Modulator[]
}

export interface ModulatableField<T> {
  target: string
  label: string
  min: number
  max: number
  step: number
  formatValue: (v: number) => string
  title?: string
  get: (design: T) => number
  set: (design: T, value: number) => T
  modulationKinds?: ModulationKind[]
  optionLabels?: readonly string[]
  wrapPeriod?: number
}

export const MODULATOR_MIN_VALUE = 0.001

const MODULATOR_ZERO_START = 0.1

export function scaleByModulator(value: number, offset: number, knobMax: number): number {
  const base = value > 0 ? value : knobMax * MODULATOR_ZERO_START
  return Math.max(MODULATOR_MIN_VALUE, base * (1 + offset))
}

export function optionForModulator(output: number, count: number): number {
  return Math.max(0, Math.min(count - 1, Math.ceil(((output + 1) / 2) * count) - 1))
}

export type ModulationKind = 'multiplicative' | 'additiveWrap'

export const MODULATION_KIND_LABELS: Record<ModulationKind, string> = {
  multiplicative: 'Scale current value',
  additiveWrap: 'Swing (wraps around)',
}

function wrapToPeriod(value: number, period: number): number {
  return ((value % period) + period) % period
}

export function resolveModulatorKinds(modulators: Modulator[]): Map<string, ModulationKind> {
  const kinds = new Map<string, ModulationKind>()
  for (const mod of modulators) {
    if (mod.enabled === false) continue
    if (mod.modulationKind && !kinds.has(mod.target)) kinds.set(mod.target, mod.modulationKind)
  }
  return kinds
}

export function applyModulatableFields<T>(
  fields: ModulatableField<T>[],
  design: T,
  offsets: Map<string, number>,
  kinds?: Map<string, ModulationKind>,
): T {
  return fields.reduce((acc, field) => {
    const offset = offsets.get(field.target)
    if (offset === undefined) return acc
    if (field.optionLabels) return field.set(acc, optionForModulator(offset, field.optionLabels.length))
    if (offset === 0) return acc
    const kind = kinds?.get(field.target) ?? field.modulationKinds?.[0] ?? 'multiplicative'
    if (kind === 'additiveWrap' && field.wrapPeriod) {
      const swung = field.get(acc) + offset * (field.wrapPeriod / 2)
      return field.set(acc, wrapToPeriod(swung, field.wrapPeriod))
    }
    return field.set(acc, scaleByModulator(field.get(acc), offset, field.max))
  }, design)
}

export interface AudioLightDesign extends LightDesignCommon {
  kind: 'audio'
  bands: FrequencyBand[]
  channelMappings: ChannelMapping[]
  sensitivity: number
  softness: number
  sharpness: number
}

export interface StaticLightDesign extends LightDesignCommon {
  kind: 'static'
  color: { r: number; g: number; b: number }
}

export interface FadeLightDesign extends LightDesignCommon {
  kind: 'fade'
  startColorSource: ColorSource
  endColorSource: ColorSource
  startBrightness: number
  endBrightness: number
  durationMs: number
  reverse: boolean
  kindModulators: Modulator[]
}

export interface StrobeLightDesign extends LightDesignCommon {
  kind: 'strobe'
  colorSource: ColorSource
  multiColorMode: 'loop' | 'stretch'
  frequencyHz: number
  burstMs: number
  cooldownMs: number
  kindModulators: Modulator[]
}

export type WaveSource = 'pulse' | 'band'

export interface WaveLightDesign extends LightDesignCommon, WaveGeometry {
  kind: 'wave'
  source: WaveSource
  band: FrequencyBand
  colorSource: ColorSource
  multiColorMode: 'loop' | 'stretch'
  shape: ModulatorShape
  rateHz: number
  kindModulators: Modulator[]
}

export type GradientRotationMode = 'off' | 'timer' | 'beat'
export type GradientRotationDirection = 'forward' | 'backward'

export interface GradientLightDesign extends LightDesignCommon {
  kind: 'gradient'
  style: GradientStyle
  colors: { r: number; g: number; b: number }[]
  reversed: boolean
  rotationMode: GradientRotationMode
  rotationDirection: GradientRotationDirection
  rotationEveryMs: number
  rotationEveryBeats: BeatInterval
  rotationMinConfidence: number
  kindModulators: Modulator[]
  bandReactive: boolean
  bands: GradientBand[]
}

export type GradientDriver = 'fixed' | 'time' | 'music'

export interface GradientBand extends FrequencyBand {
  driver: GradientDriver
  fadeMs: number
  fadeBack: boolean
}

const GRADIENT_BAND_DEFAULTS = { driver: 'music', fadeMs: 5000, fadeBack: true } as const

export function gradientUsesMusic(design: GradientLightDesign): boolean {
  return design.bandReactive && design.bands.some((band) => band.driver === 'music')
}

const GRADIENT_MIN_HZ = 20
const GRADIENT_MAX_HZ = 16000
const GRADIENT_MIN_GAP_RATIO = 1.5

type FreqRange = Pick<FrequencyBand, 'freqLo' | 'freqHi'>

function evenFreqRange(index: number, count: number): FreqRange {
  const at = (i: number) => Math.round(GRADIENT_MIN_HZ * Math.pow(GRADIENT_MAX_HZ / GRADIENT_MIN_HZ, i / count))
  return { freqLo: at(index), freqHi: at(index + 1) }
}

function widestFreqRange(ranges: FreqRange[]): FreqRange {
  return ranges.reduce((best, r) => (r.freqHi / r.freqLo > best.freqHi / best.freqLo ? r : best))
}

function freeFreqRange(taken: FreqRange[]): FreqRange {
  const gaps: FreqRange[] = []
  let from = GRADIENT_MIN_HZ
  for (const { freqLo, freqHi } of [...taken].sort((a, b) => a.freqLo - b.freqLo)) {
    if (freqLo > from) gaps.push({ freqLo: from, freqHi: freqLo })
    from = Math.max(from, freqHi)
  }
  if (from < GRADIENT_MAX_HZ) gaps.push({ freqLo: from, freqHi: GRADIENT_MAX_HZ })
  const gap = gaps.length > 0 ? widestFreqRange(gaps) : null
  if (gap && gap.freqHi / gap.freqLo >= GRADIENT_MIN_GAP_RATIO) return gap
  const { freqLo, freqHi } = widestFreqRange(taken)
  return { freqLo: Math.round(Math.sqrt(freqLo * freqHi)), freqHi }
}

function spreadMusicBands(before: GradientBand[], after: GradientBand[]): GradientBand[] {
  const musicBefore = before.filter((b) => b.driver === 'music')
  const untouched =
    musicBefore.length > 0 &&
    musicBefore.every((b, i) => {
      const even = evenFreqRange(i, musicBefore.length)
      return b.freqLo === even.freqLo && b.freqHi === even.freqHi
    })
  if (!untouched) return after
  const count = after.filter((b) => b.driver === 'music').length
  let index = 0
  return after.map((b) => (b.driver === 'music' ? { ...b, ...evenFreqRange(index++, count) } : b))
}

export function gradientBandDefaults(count: number): GradientBand[] {
  return Array.from({ length: count }, (_, i) => ({ ...GRADIENT_BAND_DEFAULTS, ...createDefaultBand(), ...evenFreqRange(i, count) }))
}

export function syncGradientBands(bands: GradientBand[], targetCount: number, removedIndex?: number): GradientBand[] {
  if (bands.length === 0) return gradientBandDefaults(targetCount)
  const next = bands.filter((_, i) => i !== removedIndex).slice(0, targetCount)
  if (next.length === bands.length && next.length === targetCount) return bands
  while (next.length < targetCount) {
    const music = next.filter((b) => b.driver === 'music')
    next.push({ ...GRADIENT_BAND_DEFAULTS, ...createDefaultBand(), ...(music.length > 0 ? freeFreqRange(music) : evenFreqRange(0, 1)) })
  }
  return spreadMusicBands(bands, next)
}

export function withGradientDriver(bands: GradientBand[], bandId: string, patch: Pick<GradientBand, 'driver' | 'colorSource'>): GradientBand[] {
  return spreadMusicBands(
    bands,
    bands.map((b) => (b.id === bandId ? { ...b, ...patch } : b)),
  )
}

export function gradientDriverLabel(index: number): string {
  return `Driver ${index + 1}`
}

export type LightDesign = AudioLightDesign | StaticLightDesign | FadeLightDesign | StrobeLightDesign | WaveLightDesign | GradientLightDesign

export const FADE_MODULATABLE_FIELDS: ModulatableField<FadeLightDesign>[] = [
  {
    target: 'fade:startBrightness',
    label: 'Start brightness',
    min: 0,
    max: 1,
    step: 0.05,
    formatValue: (v) => `${Math.round(v * 100)}%`,
    title:
      "Scales the start color's own brightness, independent of Design brightness above -- e.g. the same color at both ends with this at 0% fades it in from black instead of crossfading between two colors",
    get: (d) => d.startBrightness,
    set: (d, v) => ({ ...d, startBrightness: v }),
  },
  {
    target: 'fade:endBrightness',
    label: 'End brightness',
    min: 0,
    max: 1,
    step: 0.05,
    formatValue: (v) => `${Math.round(v * 100)}%`,
    title: "Scales the end color's own brightness, independent of Design brightness above",
    get: (d) => d.endBrightness,
    set: (d, v) => ({ ...d, endBrightness: v }),
  },
  {
    target: 'fade:durationMs',
    label: 'Duration (s)',
    min: 0.1,
    max: 15,
    step: 0.1,
    formatValue: (v) => `${v.toFixed(1)}s`,
    get: (d) => d.durationMs / 1000,
    set: (d, v) => ({ ...d, durationMs: Math.max(100, Math.round(v * 1000)) }),
  },
]

export function fadeModulatableFields(design: FadeLightDesign): ModulatableField<FadeLightDesign>[] {
  return design.startColorSource.kind === 'multi' ? FADE_MODULATABLE_FIELDS.filter((f) => f.target === 'fade:durationMs') : FADE_MODULATABLE_FIELDS
}

export const STROBE_MODULATABLE_FIELDS: ModulatableField<StrobeLightDesign>[] = [
  {
    target: 'strobe:frequencyHz',
    label: 'Frequency (Hz)',
    min: 0.5,
    max: 20,
    step: 0.5,
    formatValue: (v) => `${v.toFixed(1)} Hz`,
    title: 'On/off flashes per second while a burst is running',
    get: (d) => d.frequencyHz,
    set: (d, v) => ({ ...d, frequencyHz: v }),
  },
  {
    target: 'strobe:burstMs',
    label: 'Burst duration (s)',
    min: 0.1,
    max: 10,
    step: 0.1,
    formatValue: (v) => `${v.toFixed(1)}s`,
    get: (d) => d.burstMs / 1000,
    set: (d, v) => ({ ...d, burstMs: Math.max(100, Math.round(v * 1000)) }),
  },
  {
    target: 'strobe:cooldownMs',
    label: 'Cooldown (s)',
    min: 0.5,
    max: 60,
    step: 0.5,
    formatValue: (v) => `${v.toFixed(1)}s`,
    title:
      'How long the lights stay fully off between bursts -- the actual safety control, keep this comfortably longer than the burst',
    get: (d) => d.cooldownMs / 1000,
    set: (d, v) => ({ ...d, cooldownMs: Math.max(500, Math.round(v * 1000)) }),
  },
]

const WAVE_GRID_STEPS_MIN = 2
const WAVE_GRID_STEPS_MAX = 60

const WAVE_GEOMETRY_FIELDS: ModulatableField<WaveLightDesign>[] = [
  {
    target: 'wave:angleDeg',
    label: 'Angle',
    min: 0,
    max: 360,
    step: 1,
    formatValue: (v) => `${Math.round(v)}°`,
    modulationKinds: ['additiveWrap', 'multiplicative'],
    wrapPeriod: 360,
    get: (d) => d.angleDeg,
    set: (d, v) => ({ ...d, angleDeg: v }),
  },
  {
    target: 'wave:speed',
    label: 'Speed',
    min: 0.2,
    max: 5,
    step: 0.1,
    formatValue: (v) => `${v.toFixed(1)}×`,
    get: (d) => d.speed,
    set: (d, v) => ({ ...d, speed: v }),
  },
  {
    target: 'wave:dutyCycle',
    label: 'Wave width',
    min: 0.05,
    max: 1,
    step: 0.05,
    formatValue: (v) => `${Math.round(v * 100)}%`,
    title: 'How much of each cycle stays lit -- lower widens the dark gap between fronts by narrowing the lit front itself',
    get: (d) => d.dutyCycle,
    set: (d, v) => ({ ...d, dutyCycle: v }),
  },
  {
    target: 'wave:decay',
    label: 'Echo decay',
    min: 0,
    max: 1,
    step: 0.05,
    formatValue: (v) => `${Math.round(v * 100)}%`,
    title: 'How much the wave fades as it travels -- away from its origin (Radial) or from the side it starts on (Linear)',
    get: (d) => d.decay,
    set: (d, v) => ({ ...d, decay: v }),
  },
  {
    target: 'wave:depth',
    label: 'Depth',
    min: 0,
    max: 1,
    step: 0.05,
    formatValue: (v) => `${Math.round(v * 100)}%`,
    title: 'How far the wave swings away from a flat, steady middle -- same role a sine modulator’s own Depth plays elsewhere, just centered',
    get: (d) => d.depth,
    set: (d, v) => ({ ...d, depth: v }),
  },
  {
    target: 'wave:gridSteps',
    label: 'Resolution',
    min: 10,
    max: WAVE_GRID_STEPS_MAX,
    step: 2,
    formatValue: (v) => `${Math.round(v)}`,
    title:
      'How many cells the room is divided into along each side. Lights in the same cell get the same color. Higher is smoother but costs more to draw, lower is visibly stepped.',
    get: (d) => d.gridSteps,
    set: (d, v) => ({ ...d, gridSteps: Math.max(WAVE_GRID_STEPS_MIN, Math.min(WAVE_GRID_STEPS_MAX, Math.round(v))) }),
  },
]

function choiceField<K extends 'source' | 'waveForm' | 'shape' | 'invert'>(
  key: K,
  label: string,
  options: readonly { value: WaveLightDesign[K]; label: string }[],
  title: string,
): ModulatableField<WaveLightDesign> {
  return {
    target: `wave:${key}`,
    label,
    min: 0,
    max: options.length - 1,
    step: 1,
    optionLabels: options.map((o) => o.label),
    formatValue: (v) => options[v].label,
    title,
    get: (d) => Math.max(0, options.findIndex((o) => o.value === d[key])),
    set: (d, v) => ({ ...d, [key]: options[v].value }),
  }
}

const WAVE_CHOICE_FIELDS: ModulatableField<WaveLightDesign>[] = [
  choiceField(
    'source',
    'Source',
    [
      { value: 'pulse', label: 'Pulse' },
      { value: 'band', label: 'Band' },
    ],
    'What travels through the room: Pulse is a steady generator with its own Shape and Rate, Band is the live level of a frequency band you set up below',
  ),
  choiceField(
    'waveForm',
    'Wave form',
    [
      { value: 'linear', label: 'Linear' },
      { value: 'radial', label: 'Radial' },
    ],
    'Linear is a straight front along Angle, Radial a ring expanding from a point you click in the preview',
  ),
  choiceField(
    'shape',
    'Shape',
    (Object.keys(MODULATOR_SHAPE_LABELS) as ModulatorShape[]).map((value) => ({ value, label: MODULATOR_SHAPE_LABELS[value] })),
    'The curve a Pulse wave sends through the room',
  ),
  choiceField(
    'invert',
    'Invert',
    [
      { value: false, label: 'Off' },
      { value: true, label: 'On' },
    ],
    'On: bright at rest, dims as the wave passes',
  ),
]

export const WAVE_MODULATABLE_FIELDS: ModulatableField<WaveLightDesign>[] = [
  {
    target: 'wave:rateHz',
    label: 'Rate',
    min: 0.05,
    max: 5,
    step: 0.05,
    formatValue: (v) => `${v.toFixed(2)} Hz`,
    title:
      'How fast the signal itself oscillates in place -- independent of Speed below, which is how fast the resulting pattern travels across the room',
    get: (d) => d.rateHz,
    set: (d, v) => ({ ...d, rateHz: v }),
  },
  ...WAVE_GEOMETRY_FIELDS,
  ...WAVE_CHOICE_FIELDS,
]

export const GRADIENT_MODULATABLE_FIELDS: ModulatableField<GradientLightDesign>[] = [
  {
    target: 'gradient:orientation',
    label: 'Orientation',
    min: 0,
    max: 1,
    step: 1,
    optionLabels: ['Normal', 'Reversed'],
    formatValue: (v) => (v === 1 ? 'Reversed' : 'Normal'),
    get: (d) => (d.reversed ? 1 : 0),
    set: (d, v) => ({ ...d, reversed: v === 1 }),
  },
  {
    target: 'gradient:direction',
    label: 'Direction',
    min: 0,
    max: 1,
    step: 1,
    optionLabels: ['Forward', 'Backward'],
    formatValue: (v) => (v === 1 ? 'Backward' : 'Forward'),
    get: (d) => (d.rotationDirection === 'backward' ? 1 : 0),
    set: (d, v) => ({ ...d, rotationDirection: v === 1 ? 'backward' : 'forward' }),
  },
  {
    target: 'gradient:every',
    label: 'Every',
    min: 100,
    max: 5000,
    step: 100,
    formatValue: (v) => `${Math.round(v)}ms`,
    get: (d) => d.rotationEveryMs,
    set: (d, v) => ({ ...d, rotationEveryMs: Math.max(100, v) }),
  },
]

export function gradientFieldRequires(target: string, design: Pick<GradientLightDesign, 'rotationMode'>): string | null {
  if (target === 'gradient:direction' && design.rotationMode === 'off') return 'Rotation only'
  if (target === 'gradient:every' && design.rotationMode !== 'timer') return 'Timer only'
  return null
}

export function softnessFromBand(band: FrequencyBand): number {
  return Math.max(0, Math.min(1, (band.releaseMs - 100) / 800))
}
export function bandWithSoftness(band: FrequencyBand, softness: number): FrequencyBand {
  return { ...band, attackMs: Math.round(softness * 200), releaseMs: Math.round(100 + softness * 800) }
}

export const BAND_ALWAYS_MODULATABLE_FIELDS: ModulatableField<FrequencyBand>[] = [
  {
    target: 'band:sensitivity',
    label: 'Sensitivity',
    min: 0.1,
    max: 3,
    step: 0.1,
    formatValue: (v) => `${v.toFixed(1)}×`,
    title: "Per-band multiplier on top of the design's own sensitivity -- scales just this band's own input energy",
    get: (b) => b.sensitivity,
    set: (b, v) => ({ ...b, sensitivity: v }),
  },
  {
    target: 'band:softness',
    label: 'Softness',
    min: 0,
    max: 1,
    step: 0.05,
    formatValue: (v) => `${Math.round(v * 100)}%`,
    get: softnessFromBand,
    set: bandWithSoftness,
  },
  {
    target: 'band:sharpness',
    label: 'Sharpness',
    min: 0,
    max: 1,
    step: 0.05,
    formatValue: (v) => `${Math.round(v * 100)}%`,
    title: "Pushes a beat's final brightness away from the middle and toward fully off/fully on, on top of attack/release",
    get: (b) => b.sharpness,
    set: (b, v) => ({ ...b, sharpness: v }),
  },
]

export const BAND_ONSET_MODULATABLE_FIELDS: ModulatableField<FrequencyBand>[] = [
  {
    target: 'band:onsetPeak',
    label: 'Peak',
    min: 0,
    max: 1,
    step: 0.05,
    formatValue: (v) => `${Math.round(v * 100)}%`,
    get: (b) => b.onsetPeak,
    set: (b, v) => ({ ...b, onsetPeak: v }),
  },
  {
    target: 'band:onsetFloor',
    label: 'Floor',
    min: 0,
    max: 1,
    step: 0.05,
    formatValue: (v) => `${Math.round(v * 100)}%`,
    get: (b) => b.onsetFloor,
    set: (b, v) => ({ ...b, onsetFloor: v }),
  },
  {
    target: 'band:onsetThreshold',
    label: 'Beat sensitivity',
    min: 1.1,
    max: 3,
    step: 0.1,
    formatValue: (v) => `${v.toFixed(1)}×`,
    get: (b) => b.onsetThreshold,
    set: (b, v) => ({ ...b, onsetThreshold: v }),
  },
]

export const BAND_CONTINUOUS_MODULATABLE_FIELDS: ModulatableField<FrequencyBand>[] = [
  {
    target: 'band:autoRangeSeconds',
    label: 'Auto-range',
    min: 0,
    max: 5,
    step: 0.5,
    formatValue: (v) => `${v.toFixed(1)}s`,
    title:
      "Normalizes this band's energy against its own recent loud/quiet range (0 = off) so 0%/100% track how this band has actually been behaving lately, instead of a fixed scale real music may never reach the ends of",
    get: (b) => b.autoRangeSeconds,
    set: (b, v) => ({ ...b, autoRangeSeconds: v }),
  },
]

export function getBandModulatableFields(band: FrequencyBand): ModulatableField<FrequencyBand>[] {
  return [...BAND_ALWAYS_MODULATABLE_FIELDS, ...(band.triggerMode === 'continuous' ? BAND_CONTINUOUS_MODULATABLE_FIELDS : BAND_ONSET_MODULATABLE_FIELDS)]
}

export function isBandModulatorTargetValid(target: string, band: FrequencyBand): boolean {
  return getBandModulatableFields(band).some((f) => f.target === target)
}

export interface PlaylistStep {
  id: string
  name: string
  designIds: string[]
}

export interface Playlist {
  steps: PlaylistStep[]
  advance: {
    mode: 'manual' | 'timer' | 'beat'
    seconds: number
    beats: number
    minConfidence: number
  }
  order: 'sequential' | 'random'
}

const FIXED = (r: number, g: number, b: number): ColorSourceFixed => ({ kind: 'fixed', color: { r, g, b } })

const DEFAULT_WAVE: WaveGeometry = {
  angleDeg: 0,
  speed: 1,
  invert: false,
  waveForm: 'linear',
  originX: 0,
  originZ: 0,
  dutyCycle: 1,
  decay: 0,
  tweenMs: 0,
  depth: 1,
  gridSteps: 20,
}

const CONTINUOUS: Pick<FrequencyBand, 'triggerMode' | 'onsetPeak' | 'onsetFloor' | 'onsetThreshold' | 'sharpness' | 'autoRangeSeconds' | 'sensitivity' | 'modulators'> = {
  triggerMode: 'continuous',
  onsetPeak: 1,
  onsetFloor: 0,
  onsetThreshold: 1.5,
  sharpness: 0,
  autoRangeSeconds: 0,
  sensitivity: 1,
  modulators: [],
}

function randomId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`
}

export function createDefaultBand(): FrequencyBand {
  return {
    id: randomId('band'),
    label: 'New band',
    freqLo: 250,
    freqHi: 2000,
    shape: 'flat',
    source: 'full',
    colorSource: FIXED(255, 255, 255),
    attackMs: 50,
    releaseMs: 300,
    tweenMode: 'in-out',
    ...CONTINUOUS,
  }
}

export function createDefaultWaveBand(): FrequencyBand {
  return {
    ...createDefaultBand(),
    label: 'Beat',
    freqLo: 20,
    freqHi: 150,
    attackMs: 0,
    releaseMs: 250,
    triggerMode: 'onset',
    autoRangeSeconds: 4,
  }
}

export function createDefaultModulator(): Modulator {
  return { id: randomId('mod'), target: 'design:brightness', shape: 'sine', rateHz: 0.25, depth: 0.3, enabled: true, syncToBeat: false }
}

function vuMeterBands(): FrequencyBand[] {
  return [
    { id: 'bass', label: 'Bass', freqLo: 20, freqHi: 250, shape: 'flat', source: 'full', colorSource: FIXED(255, 30, 30), attackMs: 0, releaseMs: 500, tweenMode: 'in-out', ...CONTINUOUS },
    { id: 'mid', label: 'Mid', freqLo: 250, freqHi: 2000, shape: 'flat', source: 'full', colorSource: FIXED(30, 255, 80), attackMs: 15, releaseMs: 250, tweenMode: 'in-out', ...CONTINUOUS },
    { id: 'treble', label: 'Treble', freqLo: 2000, freqHi: 16000, shape: 'flat', source: 'full', colorSource: FIXED(60, 120, 255), attackMs: 15, releaseMs: 150, tweenMode: 'in-out', ...CONTINUOUS },
  ]
}

function roundRobinMappings(channels: { channelId: number; lightId: string | null }[], bands: FrequencyBand[]): ChannelMapping[] {
  return channels.map(({ channelId, lightId }, i) => ({
    channelId,
    lightId,
    bandIds: bands.length > 0 ? [bands[i % bands.length].id] : [],
  }))
}

function logSpreadBands(count: number): FrequencyBand[] {
  const minFreq = 20
  const maxFreq = 16000
  const hues = Array.from({ length: count }, (_, i) => (i / count) * 300)
  return Array.from({ length: count }, (_, i) => {
    const freqLo = minFreq * (maxFreq / minFreq) ** (i / count)
    const freqHi = minFreq * (maxFreq / minFreq) ** ((i + 1) / count)
    const [r, g, b] = hslToRgb(hues[i], 1, 0.5)
    return {
      id: `sweep-${i}`,
      label: `Band ${i + 1}`,
      freqLo: Math.round(freqLo),
      freqHi: Math.round(freqHi),
      shape: 'flat',
      source: 'full',
      colorSource: FIXED(r, g, b),
      attackMs: 10,
      releaseMs: 200,
      tweenMode: 'in-out' as TweenMode,
      ...CONTINUOUS,
    }
  })
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  const [r1, g1, b1] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]
  return [Math.round((r1 + m) * 255), Math.round((g1 + m) * 255), Math.round((b1 + m) * 255)]
}

export const PRESET_DESIGNS: {
  id: string
  name: string
  build: (channels: { channelId: number; lightId: string | null }[]) => AudioLightDesign
}[] = [
  {
    id: 'vu-meter',
    name: 'VU Meter',
    build: (channels) => {
      const bands = vuMeterBands()
      return {
        kind: 'audio',
        id: randomId('design'),
        name: 'VU Meter',
        channelIds: channels.map((c) => c.channelId),
        bands,
        channelMappings: roundRobinMappings(channels, bands),
        sensitivity: 1,
        softness: 0,
        sharpness: 0,
        brightness: 1,
        modulators: [],
      }
    },
  },
  {
    id: 'beat-pulse',
    name: 'Beat Pulse',
    build: (channels) => {
      const bands: FrequencyBand[] = [
        {
          id: 'pulse',
          label: 'Pulse',
          freqLo: 20,
          freqHi: 500,
          shape: 'flat',
          source: 'full',
          colorSource: FIXED(255, 255, 255),
          attackMs: 0,
          releaseMs: 400,
          tweenMode: 'in-out',
          triggerMode: 'onset',
          onsetPeak: 1,
          onsetFloor: 0,
          onsetThreshold: 1.5,
          sharpness: 0,
          autoRangeSeconds: 0,
          sensitivity: 1,
          modulators: [],
        },
      ]
      return {
        kind: 'audio',
        id: randomId('design'),
        name: 'Beat Pulse',
        channelIds: channels.map((c) => c.channelId),
        bands,
        channelMappings: channels.map(({ channelId, lightId }) => ({
          channelId,
          lightId,
          bandIds: ['pulse'],
        })),
        sensitivity: 1,
        softness: 0,
        sharpness: 0,
        brightness: 1,
        modulators: [],
      }
    },
  },
  {
    id: 'spectrum-sweep',
    name: 'Spectrum Sweep',
    build: (channels) => {
      const bands = logSpreadBands(Math.max(1, Math.min(8, channels.length)))
      return {
        kind: 'audio',
        id: randomId('design'),
        name: 'Spectrum Sweep',
        channelIds: channels.map((c) => c.channelId),
        bands,
        channelMappings: roundRobinMappings(channels, bands),
        sensitivity: 1,
        softness: 0,
        sharpness: 0,
        brightness: 1,
        modulators: [],
      }
    },
  },
]

export function createEmptyDesign(kind: LightDesignKind, name: string): LightDesign {
  const common = { id: randomId('design'), name, channelIds: [], brightness: 1, modulators: [] }
  if (kind === 'static') return { ...common, kind, color: { r: 255, g: 255, b: 255 } }
  if (kind === 'strobe') {
    return {
      ...common,
      kind,
      colorSource: FIXED(255, 255, 255),
      multiColorMode: 'loop',
      frequencyHz: 5,
      burstMs: 1000,
      cooldownMs: 4000,
      kindModulators: [],
    }
  }
  if (kind === 'fade') {
    return {
      ...common,
      kind,
      startColorSource: FIXED(0, 80, 255),
      endColorSource: FIXED(255, 60, 0),
      startBrightness: 1,
      endBrightness: 1,
      durationMs: 4000,
      reverse: true,
      kindModulators: [],
    }
  }
  if (kind === 'wave') {
    return {
      ...common,
      kind,
      colorSource: FIXED(40, 80, 255),
      multiColorMode: 'loop',
      source: 'pulse',
      band: createDefaultWaveBand(),
      shape: 'sine',
      rateHz: 0.5,
      ...DEFAULT_WAVE,
      kindModulators: [],
    }
  }
  if (kind === 'gradient') {
    return {
      ...common,
      kind,
      style: 'random',
      colors: [{ r: 0, g: 80, b: 255 }, { r: 255, g: 0, b: 120 }],
      reversed: false,
      rotationMode: 'off',
      rotationDirection: 'forward',
      rotationEveryMs: 1000,
      rotationEveryBeats: 1,
      rotationMinConfidence: 0.5,
      kindModulators: [],
      bandReactive: false,
      bands: gradientBandDefaults(2),
    }
  }
  return { ...common, kind, bands: [createDefaultBand()], channelMappings: [], sensitivity: 1, softness: 0, sharpness: 0 }
}

function normalizeBand(band: FrequencyBand): FrequencyBand {
  return { ...CONTINUOUS, ...band, tweenMode: band.tweenMode ?? 'in-out', shape: band.shape ?? 'flat', source: band.source ?? 'full' }
}

export function resolveDesignForChannels(
  design: LightDesign,
  allAreaChannels: { channelId: number; lightId: string | null }[],
): LightDesign {
  const lightIdByChannelId = new Map(allAreaChannels.map((c) => [c.channelId, c.lightId]))
  const claimedIds = design.channelIds.filter((id) => lightIdByChannelId.has(id))
  const brightness = design.brightness ?? 1
  const modulators = design.modulators ?? []
  const kind: LightDesignKind = design.kind ?? 'audio'

  if (kind === 'static') {
    const d = design as StaticLightDesign
    return { ...d, kind, channelIds: claimedIds, brightness, modulators, color: d.color ?? { r: 255, g: 255, b: 255 } }
  }
  if (kind === 'strobe') {
    const d = design as StrobeLightDesign & { color?: { r: number; g: number; b: number } }
    return {
      ...d,
      kind,
      channelIds: claimedIds,
      brightness,
      modulators,
      colorSource: d.colorSource ?? (d.color ? FIXED(d.color.r, d.color.g, d.color.b) : FIXED(255, 255, 255)),
      multiColorMode: d.multiColorMode ?? 'loop',
      frequencyHz: d.frequencyHz ?? 5,
      burstMs: d.burstMs ?? 1000,
      cooldownMs: d.cooldownMs ?? 4000,
      kindModulators: d.kindModulators ?? [],
    }
  }
  if (kind === 'fade') {
    const d = design as FadeLightDesign & { startColor?: { r: number; g: number; b: number }; endColor?: { r: number; g: number; b: number } }
    return {
      ...d,
      kind,
      channelIds: claimedIds,
      brightness,
      modulators,
      startColorSource: d.startColorSource ?? (d.startColor ? FIXED(d.startColor.r, d.startColor.g, d.startColor.b) : FIXED(0, 80, 255)),
      endColorSource: d.endColorSource ?? (d.endColor ? FIXED(d.endColor.r, d.endColor.g, d.endColor.b) : FIXED(255, 60, 0)),
      startBrightness: d.startBrightness ?? 1,
      endBrightness: d.endBrightness ?? 1,
      durationMs: d.durationMs ?? 4000,
      reverse: d.reverse ?? false,
      kindModulators: d.kindModulators ?? [],
    }
  }
  if (kind === 'wave') {
    const d = design as WaveLightDesign & { color?: { r: number; g: number; b: number } }
    return {
      ...DEFAULT_WAVE,
      ...d,
      kind,
      channelIds: claimedIds,
      brightness,
      modulators,
      colorSource: d.colorSource ?? (d.color ? FIXED(d.color.r, d.color.g, d.color.b) : FIXED(40, 80, 255)),
      multiColorMode: d.multiColorMode ?? 'loop',
      source: d.source ?? 'pulse',
      band: d.band ? normalizeBand(d.band) : createDefaultWaveBand(),
      shape: d.shape ?? 'sine',
      rateHz: d.rateHz ?? 0.5,
      kindModulators: d.kindModulators ?? [],
    }
  }
  if (kind === 'gradient') {
    const d = design as GradientLightDesign & { colorA?: { r: number; g: number; b: number }; colorB?: { r: number; g: number; b: number } }
    const style = d.style ?? 'random'
    const rawColors = d.colors ?? (d.colorA && d.colorB ? [d.colorA, d.colorB] : [{ r: 0, g: 80, b: 255 }, { r: 255, g: 0, b: 120 }])
    const { minColors, maxColors } = GRADIENT_STYLES[style]
    const colors =
      rawColors.length > maxColors
        ? rawColors.slice(0, maxColors)
        : rawColors.length < minColors
          ? [...rawColors, ...Array.from({ length: minColors - rawColors.length }, () => rawColors[rawColors.length - 1] ?? { r: 255, g: 255, b: 255 })]
          : rawColors
    return {
      ...d,
      kind,
      channelIds: claimedIds,
      brightness,
      modulators,
      style,
      colors,
      reversed: d.reversed ?? false,
      rotationMode: d.rotationMode ?? 'off',
      rotationDirection: d.rotationDirection ?? 'forward',
      rotationEveryMs: d.rotationEveryMs ?? 1000,
      rotationEveryBeats: d.rotationEveryBeats ?? 1,
      rotationMinConfidence: d.rotationMinConfidence ?? 0.5,
      kindModulators: d.kindModulators ?? [],
      bandReactive: d.bandReactive ?? false,
      bands: syncGradientBands(
        (d.bands ?? []).map((band) => ({ ...GRADIENT_BAND_DEFAULTS, ...band, ...normalizeBand(band) })),
        colors.length,
      ),
    }
  }

  const legacy = design as AudioLightDesign & { allowWave?: boolean; wave?: Partial<WaveGeometry>; waveModulators?: Modulator[] }
  if (legacy.allowWave && legacy.wave && legacy.bands.length === 1) {
    const band = normalizeBand(legacy.bands[0])
    return {
      ...DEFAULT_WAVE,
      ...legacy.wave,
      kind: 'wave',
      id: legacy.id,
      name: legacy.name,
      channelIds: claimedIds,
      brightness,
      modulators: modulators.filter((m) => m.target === 'design:brightness'),
      source: 'band',
      band: {
        ...band,
        sensitivity: band.sensitivity * (legacy.sensitivity ?? 1),
        attackMs: band.attackMs + (legacy.softness ?? 0) * (800 - band.attackMs),
        releaseMs: band.releaseMs + (legacy.softness ?? 0) * (800 - band.releaseMs),
      },
      colorSource: band.colorSource,
      multiColorMode: 'loop',
      shape: 'sine',
      rateHz: 0.5,
      kindModulators: legacy.waveModulators ?? [],
    }
  }

  const d = design as AudioLightDesign
  const byChannelId = new Map(d.channelMappings.map((m) => [m.channelId, m]))
  const bands = d.bands.map(normalizeBand)
  const bandIds = new Set(bands.map((b) => b.id))
  return {
    ...d,
    kind,
    bands,
    brightness,
    softness: d.softness ?? 0,
    sharpness: d.sharpness ?? 0,
    channelIds: claimedIds,
    channelMappings: claimedIds.map((channelId) => {
      const existing = byChannelId.get(channelId)
      const lightId = lightIdByChannelId.get(channelId) ?? null
      if (existing) return { channelId, lightId, bandIds: existing.bandIds.filter((id) => bandIds.has(id)) }
      return { channelId, lightId, bandIds: bands[0] ? [bands[0].id] : [] }
    }),
    modulators: d.modulators ?? [],
  }
}

export function createDefaultPlaylist(): Playlist {
  return { steps: [], advance: { mode: 'manual', seconds: 30, beats: 16, minConfidence: 0.2 }, order: 'sequential' }
}

type ModulatorWaveform = Pick<Modulator, 'shape' | 'rateHz' | 'phaseShift' | 'pulseWidth'>

export function sampleModulator(mod: ModulatorWaveform, nowMs: number): number {
  const phase = (nowMs / 1000) * mod.rateHz - (mod.phaseShift ?? 0)
  const cyclePosition = phase - Math.floor(phase)
  switch (mod.shape) {
    case 'sine':
      return Math.sin(phase * Math.PI * 2)
    case 'sawtooth':
      return cyclePosition * 2 - 1
    case 'random-steps':
      return hashToUnit(Math.floor(phase)) * 2 - 1
    case 'stutter':
      return cyclePosition < (mod.pulseWidth ?? 0.5) ? 1 : 0
  }
}

export interface ModulatorBeatSync {
  bpm: number
  anchorMs: number
  beatIndex: number
  confidence: number
}

export function resolveBeatSync(
  mod: { syncToBeat?: boolean; syncEveryBeats?: BeatInterval; syncToBeatMinConfidence?: number },
  nowMs: number,
  beat?: ModulatorBeatSync | null,
): { rateHz: number; elapsedMs: number; cyclesElapsed: number } | null {
  if (!mod.syncToBeat || !beat || beat.confidence < (mod.syncToBeatMinConfidence ?? 0)) return null
  const everyBeats = mod.syncEveryBeats ?? 1
  const beatMs = 60000 / beat.bpm
  const cycleMs = beatMs * everyBeats
  const cycleIndex = Math.floor((beat.beatIndex - 1) / everyBeats)
  const sinceCycleStart = nowMs - beat.anchorMs + (beat.beatIndex % everyBeats) * beatMs
  return {
    rateHz: 1000 / cycleMs,
    elapsedMs: ((sinceCycleStart % cycleMs) + cycleMs) % cycleMs,
    cyclesElapsed: cycleIndex + Math.max(0, Math.min(0.999, (beat.beatIndex * beatMs + nowMs - beat.anchorMs) / cycleMs - cycleIndex)),
  }
}

export function effectiveModulatorSample(
  mod: ModulatorWaveform & { syncToBeat?: boolean; syncEveryBeats?: BeatInterval; syncToBeatMinConfidence?: number },
  nowMs: number,
  beat?: ModulatorBeatSync | null,
): number {
  const sync = resolveBeatSync(mod, nowMs, beat)
  if (!sync) return sampleModulator(mod, nowMs)
  if (mod.shape === 'random-steps') return sampleModulator({ ...mod, rateHz: 1 }, sync.cyclesElapsed * 1000)
  return sampleModulator({ ...mod, rateHz: sync.rateHz }, sync.elapsedMs)
}

function quantizeWavePosition(value: number, gridSteps: number): number {
  if (!Number.isFinite(gridSteps) || gridSteps < 1) return value
  const cellSize = 2 / gridSteps
  const clamped = Math.max(-1, Math.min(1, value))
  const cellIndex = Math.min(gridSteps - 1, Math.floor((clamped + 1) / cellSize))
  return -1 + (cellIndex + 0.5) * cellSize
}

export function waveDelayMs(wave: WaveGeometry, position: { x: number; z: number }): { delayMs: number; distance: number } {
  const x = quantizeWavePosition(position.x, wave.gridSteps)
  const z = quantizeWavePosition(position.z, wave.gridSteps)
  if (wave.waveForm === 'radial') {
    const dx = x - wave.originX
    const dz = z - wave.originZ
    const distance = Math.sqrt(dx * dx + dz * dz)
    return { delayMs: wave.speed > 0 ? Math.max(0, (distance / wave.speed) * 1000) : 0, distance }
  }
  const angleRad = (wave.angleDeg * Math.PI) / 180
  const cos = Math.cos(angleRad)
  const sin = Math.sin(angleRad)
  const coord = x * cos + z * sin
  const maxExtent = Math.abs(cos) + Math.abs(sin)
  const distance = coord + maxExtent
  return { delayMs: wave.speed > 0 ? Math.max(0, (distance / wave.speed) * 1000) : 0, distance }
}

export function shapeDutyCycle(value: number, dutyCycle: number): number {
  if (dutyCycle >= 1) return value
  const threshold = 1 - Math.max(0, dutyCycle)
  return value <= threshold ? 0 : (value - threshold) / (1 - threshold)
}

export function waveDecayFactor(wave: WaveGeometry, distance: number): number {
  if (wave.decay <= 0) return 1
  return Math.pow(Math.max(0.001, 1 - wave.decay), Math.max(0, distance))
}

export function easeWaveGeometry<T extends WaveGeometry>(prev: WaveGeometry, target: T, dtMs: number): T {
  if (target.tweenMs <= 0) return target
  const t = Math.min(1, Math.max(0, dtMs) / target.tweenMs)
  const lerp = (a: number, b: number) => a + (b - a) * t
  const angleDelta = ((((target.angleDeg - prev.angleDeg + 540) % 360) + 360) % 360) - 180
  return {
    ...target,
    angleDeg: target.angleDeg === prev.angleDeg ? prev.angleDeg : (((prev.angleDeg + angleDelta * t) % 360) + 360) % 360,
    speed: lerp(prev.speed, target.speed),
    dutyCycle: lerp(prev.dutyCycle, target.dutyCycle),
    decay: lerp(prev.decay, target.decay),
    depth: lerp(prev.depth, target.depth),
    originX: lerp(prev.originX, target.originX),
    originZ: lerp(prev.originZ, target.originZ),
  }
}

export function isKindFieldModulated(design: { kindModulators: Modulator[] }, target: string): boolean {
  return design.kindModulators.some((m) => m.enabled !== false && m.target === target)
}

export function waveUsesBand(design: Pick<WaveLightDesign, 'source' | 'kindModulators'>): boolean {
  return design.source === 'band' || isKindFieldModulated(design, 'wave:source')
}

export function waveFieldRequires(target: string, design: Pick<WaveLightDesign, 'waveForm' | 'source' | 'kindModulators'>): string | null {
  if (target === 'wave:angleDeg' && design.waveForm === 'radial' && !isKindFieldModulated(design, 'wave:waveForm')) return 'Linear only'
  if ((target === 'wave:rateHz' || target === 'wave:shape') && design.source === 'band' && !isKindFieldModulated(design, 'wave:source'))
    return 'Pulse only'
  return null
}

export function shapeWaveSignal(wave: WaveGeometry, signal: number, distance?: number): number {
  let value = 0.5 + (signal - 0.5) * wave.depth
  if (distance !== undefined) value = shapeDutyCycle(value, wave.dutyCycle) * waveDecayFactor(wave, distance)
  return wave.invert ? 1 - value : value
}

export function sampleWaveDesign(
  design: WaveGeometry & { shape: ModulatorShape; rateHz: number },
  nowMs: number,
  position?: { x: number; z: number },
): number {
  const projected = position && waveDelayMs(design, position)
  const raw = sampleModulator({ shape: design.shape, rateHz: design.rateHz }, nowMs - (projected?.delayMs ?? 0))
  return shapeWaveSignal(design, design.shape === 'stutter' ? raw : (raw + 1) / 2, projected?.distance)
}

const WAVE_COLOR_STRETCH_SPAN = 2.5

const BAND_WAVE_COLOR_RATE_HZ = 2

export function resolveWaveColor(
  design: WaveGeometry & { source?: WaveSource; rateHz: number; multiColorMode: 'loop' | 'stretch' },
  distance: number,
  colors: { r: number; g: number; b: number }[],
): { r: number; g: number; b: number } {
  if (colors.length <= 1) return colors[0] ?? { r: 255, g: 255, b: 255 }
  const dist = Math.max(0, distance)
  if (design.multiColorMode === 'stretch') {
    const frac = Math.min(0.999, dist / WAVE_COLOR_STRETCH_SPAN)
    return colors[Math.floor(frac * colors.length)]
  }
  const wavelength = Math.max(0.05, design.speed / (design.source === 'band' ? BAND_WAVE_COLOR_RATE_HZ : Math.max(0.05, design.rateHz)))
  const ringIndex = Math.floor(dist / wavelength)
  return colors[ringIndex % colors.length]
}

function hashToUnit(n: number): number {
  const x = Math.sin(n * 12.9898) * 43758.5453
  return x - Math.floor(x)
}

export function modulatorOutput(mod: { depth: number; bias?: number }, sample: number): number {
  return Math.max(-1, Math.min(1, (mod.bias ?? 0) + mod.depth * sample))
}

export function resolveModulatorOffsets(modulators: Modulator[], nowMs: number, beat?: ModulatorBeatSync | null): Map<string, number> {
  const offsets = new Map<string, number>()
  for (const mod of modulators) {
    if (mod.enabled === false) continue
    const output = modulatorOutput(mod, effectiveModulatorSample(mod, nowMs, beat))
    offsets.set(mod.target, (offsets.get(mod.target) ?? 0) + output)
  }
  return offsets
}
