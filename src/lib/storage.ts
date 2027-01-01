import { DEFAULT_TERRAIN_SETTINGS } from './musicTerrainCanvas'
import { DEVICE_CATEGORIES, type DeviceCategory } from './deviceCategory'

export interface BridgeConfig {
  bridgeIp: string
  appKey?: string
  clientKey?: string
}

const STORAGE_KEY = 'hue.bridgeConfig'

export function loadBridgeConfig(): BridgeConfig | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? (JSON.parse(raw) as BridgeConfig) : null
  } catch {
    return null
  }
}

export function saveBridgeConfig(config: BridgeConfig): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ bridgeIp: config.bridgeIp }))
}

export function clearBridgeConfig(): void {
  localStorage.removeItem(STORAGE_KEY)
}

export type ConnectionMode = 'local' | 'remote'

const MODE_STORAGE_KEY = 'hue.connectionMode'

export function loadConnectionMode(): ConnectionMode {
  try {
    return localStorage.getItem(MODE_STORAGE_KEY) === 'remote' ? 'remote' : 'local'
  } catch {
    return 'local'
  }
}

export function saveConnectionMode(mode: ConnectionMode): void {
  try {
    localStorage.setItem(MODE_STORAGE_KEY, mode)
  } catch {
  }
}

const CONTENT_SECTION_KEY = 'hue.contentSection'

export function loadContentSection(): string | null {
  try {
    return localStorage.getItem(CONTENT_SECTION_KEY)
  } catch {
    return null
  }
}

export function saveContentSection(id: string): void {
  try {
    localStorage.setItem(CONTENT_SECTION_KEY, id)
  } catch {
  }
}

const EVENT_LOG_PAGE_SIZE_KEY = 'hue.eventLogPageSize'

export function loadEventLogPageSize(): number | null {
  try {
    const raw = localStorage.getItem(EVENT_LOG_PAGE_SIZE_KEY)
    const parsed = raw ? Number(raw) : NaN
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null
  } catch {
    return null
  }
}

export function saveEventLogPageSize(pageSize: number): void {
  try {
    localStorage.setItem(EVENT_LOG_PAGE_SIZE_KEY, String(pageSize))
  } catch {
  }
}

const AUTOMATIONS_TAB_KEY = 'hue.automationsTab'

export function loadAutomationsTab(): string | null {
  try {
    return localStorage.getItem(AUTOMATIONS_TAB_KEY)
  } catch {
    return null
  }
}

export function saveAutomationsTab(id: string): void {
  try {
    localStorage.setItem(AUTOMATIONS_TAB_KEY, id)
  } catch {
  }
}

const SCENES_TAB_KEY = 'hue.scenesTab'

export function loadScenesTab(): string | null {
  try {
    return localStorage.getItem(SCENES_TAB_KEY)
  } catch {
    return null
  }
}

export function saveScenesTab(id: string): void {
  try {
    localStorage.setItem(SCENES_TAB_KEY, id)
  } catch {
  }
}

const EVENT_STREAM_TAB_KEY = 'hue.eventStreamTab'

export function loadEventStreamTab(): string | null {
  try {
    return localStorage.getItem(EVENT_STREAM_TAB_KEY)
  } catch {
    return null
  }
}

export function saveEventStreamTab(id: string): void {
  try {
    localStorage.setItem(EVENT_STREAM_TAB_KEY, id)
  } catch {
  }
}

const API_SANDBOX_TAB_KEY = 'hue.apiSandboxTab'

export function loadApiSandboxTab(): string | null {
  try {
    return localStorage.getItem(API_SANDBOX_TAB_KEY)
  } catch {
    return null
  }
}

export function saveApiSandboxTab(id: string): void {
  try {
    localStorage.setItem(API_SANDBOX_TAB_KEY, id)
  } catch {
  }
}

const GROUPS_TAB_KEY = 'hue.groupsTab'

export function loadGroupsTab(): string | null {
  try {
    return localStorage.getItem(GROUPS_TAB_KEY)
  } catch {
    return null
  }
}

export function saveGroupsTab(id: string): void {
  try {
    localStorage.setItem(GROUPS_TAB_KEY, id)
  } catch {
  }
}

const SETTINGS_TAB_KEY = 'hue.settingsTab'

export function loadSettingsTab(): string | null {
  try {
    return localStorage.getItem(SETTINGS_TAB_KEY)
  } catch {
    return null
  }
}

export function saveSettingsTab(id: string): void {
  try {
    localStorage.setItem(SETTINGS_TAB_KEY, id)
  } catch {
  }
}

const LAYOUT_VIEW_3D_KEY = 'hue.layoutView3D'

export function loadOverviewView3D(): boolean {
  try {
    return localStorage.getItem(LAYOUT_VIEW_3D_KEY) === 'true'
  } catch {
    return false
  }
}

export function saveOverviewView3D(view3D: boolean): void {
  try {
    if (view3D) {
      localStorage.setItem(LAYOUT_VIEW_3D_KEY, 'true')
    } else {
      localStorage.removeItem(LAYOUT_VIEW_3D_KEY)
    }
  } catch {
  }
}

const LAYOUT_VIEW_OPTIONS_HIDDEN_CATEGORIES_KEY = 'hue.layoutViewOptionsHiddenCategories'

export function loadOverviewViewOptionsHiddenCategories(): DeviceCategory[] {
  try {
    const raw = localStorage.getItem(LAYOUT_VIEW_OPTIONS_HIDDEN_CATEGORIES_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((c): c is DeviceCategory => DEVICE_CATEGORIES.includes(c))
  } catch {
    return []
  }
}

export function saveOverviewViewOptionsHiddenCategories(categories: DeviceCategory[]): void {
  try {
    if (categories.length === 0) {
      localStorage.removeItem(LAYOUT_VIEW_OPTIONS_HIDDEN_CATEGORIES_KEY)
    } else {
      localStorage.setItem(LAYOUT_VIEW_OPTIONS_HIDDEN_CATEGORIES_KEY, JSON.stringify(categories))
    }
  } catch {
  }
}

function loadBooleanFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === 'true'
  } catch {
    return false
  }
}

function saveBooleanFlag(key: string, value: boolean): void {
  try {
    if (value) localStorage.setItem(key, 'true')
    else localStorage.removeItem(key)
  } catch {
  }
}

const LAYOUT_VIEW_OPTIONS_HIDE_WALLS_KEY = 'hue.layoutViewOptionsHideWalls'

export function loadOverviewViewOptionsHideWalls(): boolean {
  return loadBooleanFlag(LAYOUT_VIEW_OPTIONS_HIDE_WALLS_KEY)
}

export function saveOverviewViewOptionsHideWalls(hide: boolean): void {
  saveBooleanFlag(LAYOUT_VIEW_OPTIONS_HIDE_WALLS_KEY, hide)
}

const LAYOUT_VIEW_OPTIONS_HIDE_FIXTURES_KEY = 'hue.layoutViewOptionsHideFixtures'

export function loadOverviewViewOptionsHideFixtures(): boolean {
  return loadBooleanFlag(LAYOUT_VIEW_OPTIONS_HIDE_FIXTURES_KEY)
}

export function saveOverviewViewOptionsHideFixtures(hide: boolean): void {
  saveBooleanFlag(LAYOUT_VIEW_OPTIONS_HIDE_FIXTURES_KEY, hide)
}

const LAYOUT_VIEW_OPTIONS_HIDE_ROOM_NAMES_KEY = 'hue.layoutViewOptionsHideRoomNames'

export function loadOverviewViewOptionsHideRoomNames(): boolean {
  return loadBooleanFlag(LAYOUT_VIEW_OPTIONS_HIDE_ROOM_NAMES_KEY)
}

export function saveOverviewViewOptionsHideRoomNames(hide: boolean): void {
  saveBooleanFlag(LAYOUT_VIEW_OPTIONS_HIDE_ROOM_NAMES_KEY, hide)
}

const LAYOUT_VIEW_OPTIONS_HIDE_TEMPERATURE_KEY = 'hue.layoutViewOptionsHideTemperature'

export function loadOverviewViewOptionsHideTemperature(): boolean {
  return loadBooleanFlag(LAYOUT_VIEW_OPTIONS_HIDE_TEMPERATURE_KEY)
}

export function saveOverviewViewOptionsHideTemperature(hide: boolean): void {
  saveBooleanFlag(LAYOUT_VIEW_OPTIONS_HIDE_TEMPERATURE_KEY, hide)
}

const LAYOUT_VIEW_FLOOR_KEY_PREFIX = 'hue.layoutViewFloor.'

export function loadOverviewViewFloor(bridgeId: string): string | null {
  try {
    return localStorage.getItem(LAYOUT_VIEW_FLOOR_KEY_PREFIX + bridgeId)
  } catch {
    return null
  }
}

export function saveOverviewViewFloor(bridgeId: string, floorId: string | null): void {
  try {
    const key = LAYOUT_VIEW_FLOOR_KEY_PREFIX + bridgeId
    if (floorId === null) {
      localStorage.removeItem(key)
    } else {
      localStorage.setItem(key, floorId)
    }
  } catch {
  }
}

const LAYOUT_VIEW_SPIN_KEY = 'hue.layoutViewSpin'

export function loadOverviewViewSpin(fallback: number): number {
  try {
    const raw = localStorage.getItem(LAYOUT_VIEW_SPIN_KEY)
    if (raw === null) return fallback
    const parsed = Number(raw)
    return Number.isFinite(parsed) ? parsed : fallback
  } catch {
    return fallback
  }
}

export function saveOverviewViewSpin(spinDeg: number): void {
  try {
    localStorage.setItem(LAYOUT_VIEW_SPIN_KEY, String(spinDeg))
  } catch {
  }
}

const LAYOUT_VIEW_TILT_KEY = 'hue.layoutViewTilt'

export function loadOverviewViewTilt(fallback: number): number {
  try {
    const raw = localStorage.getItem(LAYOUT_VIEW_TILT_KEY)
    if (raw === null) return fallback
    const parsed = Number(raw)
    return Number.isFinite(parsed) ? parsed : fallback
  } catch {
    return fallback
  }
}

export function saveOverviewViewTilt(tiltDeg: number): void {
  try {
    localStorage.setItem(LAYOUT_VIEW_TILT_KEY, String(tiltDeg))
  } catch {
  }
}

export type Theme = 'light' | 'dark' | 'auto' | 'blade-runner' | 'synth' | 'filament'

const THEME_KEY = 'hue.theme'

export function loadTheme(): Theme {
  try {
    const raw = localStorage.getItem(THEME_KEY)
    return raw === 'light' || raw === 'dark' || raw === 'blade-runner' || raw === 'synth' || raw === 'filament' ? raw : 'auto'
  } catch {
    return 'auto'
  }
}

export function saveTheme(theme: Theme): void {
  try {
    if (theme === 'auto') {
      localStorage.removeItem(THEME_KEY)
    } else {
      localStorage.setItem(THEME_KEY, theme)
    }
  } catch {
  }
}

export type UnitSystem = 'metric' | 'imperial'

const UNIT_SYSTEM_KEY = 'hue.unitSystem'

export function loadUnitSystem(): UnitSystem {
  try {
    return localStorage.getItem(UNIT_SYSTEM_KEY) === 'imperial' ? 'imperial' : 'metric'
  } catch {
    return 'metric'
  }
}

export function saveUnitSystem(unitSystem: UnitSystem): void {
  try {
    if (unitSystem === 'metric') {
      localStorage.removeItem(UNIT_SYSTEM_KEY)
    } else {
      localStorage.setItem(UNIT_SYSTEM_KEY, unitSystem)
    }
  } catch {
  }
}

const SHOW_FPS_COUNTER_KEY = 'hue.showFpsCounter'

export function loadShowFpsCounter(): boolean {
  try {
    return localStorage.getItem(SHOW_FPS_COUNTER_KEY) !== 'false'
  } catch {
    return true
  }
}

export function saveShowFpsCounter(show: boolean): void {
  try {
    if (show) {
      localStorage.removeItem(SHOW_FPS_COUNTER_KEY)
    } else {
      localStorage.setItem(SHOW_FPS_COUNTER_KEY, 'false')
    }
  } catch {
  }
}

const SHOW_QUEUE_COUNTER_KEY = 'hue.showQueueCounter'

export function loadShowQueueCounter(): boolean {
  try {
    return localStorage.getItem(SHOW_QUEUE_COUNTER_KEY) !== 'false'
  } catch {
    return true
  }
}

export function saveShowQueueCounter(show: boolean): void {
  try {
    if (show) {
      localStorage.removeItem(SHOW_QUEUE_COUNTER_KEY)
    } else {
      localStorage.setItem(SHOW_QUEUE_COUNTER_KEY, 'false')
    }
  } catch {
  }
}

const TERRAIN_SETTINGS_KEY = 'hue.terrainSettings'

export function loadTerrainSettings(): import('./musicTerrainCanvas').TerrainSettings {
  try {
    const raw = localStorage.getItem(TERRAIN_SETTINGS_KEY)
    if (!raw) return DEFAULT_TERRAIN_SETTINGS
    return { ...DEFAULT_TERRAIN_SETTINGS, ...(JSON.parse(raw) as Partial<import('./musicTerrainCanvas').TerrainSettings>) }
  } catch {
    return DEFAULT_TERRAIN_SETTINGS
  }
}

export function saveTerrainSettings(settings: import('./musicTerrainCanvas').TerrainSettings): void {
  try {
    localStorage.setItem(TERRAIN_SETTINGS_KEY, JSON.stringify(settings))
  } catch {
  }
}

export interface BeatBandRange {
  freqLo: number
  freqHi: number
}

export const DEFAULT_BEAT_BAND_RANGE: BeatBandRange = { freqLo: 20, freqHi: 150 }

const BEAT_BAND_RANGE_KEY = 'hue.beatBandRange'

export function loadBeatBandRange(): BeatBandRange {
  try {
    const raw = localStorage.getItem(BEAT_BAND_RANGE_KEY)
    if (!raw) return DEFAULT_BEAT_BAND_RANGE
    return { ...DEFAULT_BEAT_BAND_RANGE, ...(JSON.parse(raw) as Partial<BeatBandRange>) }
  } catch {
    return DEFAULT_BEAT_BAND_RANGE
  }
}

export function saveBeatBandRange(range: BeatBandRange): void {
  try {
    localStorage.setItem(BEAT_BAND_RANGE_KEY, JSON.stringify(range))
  } catch {
  }
}

export interface BeatTempoRange {
  minBpm: number
  maxBpm: number
}

export const DEFAULT_BEAT_TEMPO_RANGE: BeatTempoRange = { minBpm: 60, maxBpm: 200 }

const BEAT_TEMPO_RANGE_KEY = 'hue.beatTempoRange'

export function loadBeatTempoRange(): BeatTempoRange {
  try {
    const raw = localStorage.getItem(BEAT_TEMPO_RANGE_KEY)
    if (!raw) return DEFAULT_BEAT_TEMPO_RANGE
    return { ...DEFAULT_BEAT_TEMPO_RANGE, ...(JSON.parse(raw) as Partial<BeatTempoRange>) }
  } catch {
    return DEFAULT_BEAT_TEMPO_RANGE
  }
}

export function saveBeatTempoRange(range: BeatTempoRange): void {
  try {
    localStorage.setItem(BEAT_TEMPO_RANGE_KEY, JSON.stringify(range))
  } catch {
  }
}

export type RoomBackgroundMode = 'default' | 'spectrum' | 'terrain' | 'meter' | 'placement' | 'lights' | 'wave'

const ROOM_BACKGROUND_MODE_KEY = 'hue.roomBackgroundMode'

export function loadRoomBackgroundMode(): RoomBackgroundMode {
  try {
    const raw = localStorage.getItem(ROOM_BACKGROUND_MODE_KEY)
    if (raw === 'spectrum' || raw === 'terrain' || raw === 'meter' || raw === 'placement' || raw === 'lights' || raw === 'wave') return raw
    return 'default'
  } catch {
    return 'default'
  }
}

export function saveRoomBackgroundMode(mode: RoomBackgroundMode): void {
  try {
    if (mode === 'default') localStorage.removeItem(ROOM_BACKGROUND_MODE_KEY)
    else localStorage.setItem(ROOM_BACKGROUND_MODE_KEY, mode)
  } catch {
  }
}

export interface MusicSyncPreference {
  configId: string
}

const MUSIC_SYNC_KEY = 'hue.musicSync'

export function loadMusicSyncPreference(): MusicSyncPreference | null {
  try {
    const raw = localStorage.getItem(MUSIC_SYNC_KEY)
    return raw ? (JSON.parse(raw) as MusicSyncPreference) : null
  } catch {
    return null
  }
}

export function saveMusicSyncPreference(pref: MusicSyncPreference | null): void {
  try {
    if (pref) {
      localStorage.setItem(MUSIC_SYNC_KEY, JSON.stringify(pref))
    } else {
      localStorage.removeItem(MUSIC_SYNC_KEY)
    }
  } catch {
  }
}

const REST_GRADIENT_LIGHTS_KEY_PREFIX = 'hue.entertainmentRestGradientLights.'

export function loadRestGradientLightIds(configId: string): string[] {
  try {
    const raw = localStorage.getItem(REST_GRADIENT_LIGHTS_KEY_PREFIX + configId)
    return raw ? (JSON.parse(raw) as string[]) : []
  } catch {
    return []
  }
}

export function saveRestGradientLightIds(configId: string, lightIds: string[]): void {
  try {
    const key = REST_GRADIENT_LIGHTS_KEY_PREFIX + configId
    if (lightIds.length === 0) {
      localStorage.removeItem(key)
    } else {
      localStorage.setItem(key, JSON.stringify(lightIds))
    }
  } catch {
  }
}

const EVENTSTREAM_AUTOMATIONS_NOTICE_KEY = 'hue.eventStreamAutomationsNoticeDismissed'

export function loadEventStreamAutomationsNoticeDismissed(): boolean {
  try {
    return localStorage.getItem(EVENTSTREAM_AUTOMATIONS_NOTICE_KEY) === 'true'
  } catch {
    return false
  }
}

export function dismissEventStreamAutomationsNotice(): void {
  try {
    localStorage.setItem(EVENTSTREAM_AUTOMATIONS_NOTICE_KEY, 'true')
  } catch {
  }
}

const AUTOMATIONS_HUE_NATIVE_NOTICE_KEY = 'hue.automationsHueNativeNoticeDismissed'

export function loadAutomationsHueNativeNoticeDismissed(): boolean {
  try {
    return localStorage.getItem(AUTOMATIONS_HUE_NATIVE_NOTICE_KEY) === 'true'
  } catch {
    return false
  }
}

export function dismissAutomationsHueNativeNotice(): void {
  try {
    localStorage.setItem(AUTOMATIONS_HUE_NATIVE_NOTICE_KEY, 'true')
  } catch {
  }
}

const LIGHT_SENSITIVITY_NOTICE_KEY = 'hue.lightSensitivityNoticeDismissed'

export function loadLightSensitivityNoticeDismissed(): boolean {
  try {
    return localStorage.getItem(LIGHT_SENSITIVITY_NOTICE_KEY) === 'true'
  } catch {
    return false
  }
}

export function dismissLightSensitivityNotice(): void {
  try {
    localStorage.setItem(LIGHT_SENSITIVITY_NOTICE_KEY, 'true')
  } catch {
  }
}

const SCENES_HUE_NATIVE_NOTICE_KEY = 'hue.scenesHueNativeNoticeDismissed'

export function loadScenesHueNativeNoticeDismissed(): boolean {
  try {
    return localStorage.getItem(SCENES_HUE_NATIVE_NOTICE_KEY) === 'true'
  } catch {
    return false
  }
}

export function dismissScenesHueNativeNotice(): void {
  try {
    localStorage.setItem(SCENES_HUE_NATIVE_NOTICE_KEY, 'true')
  } catch {
  }
}

for (const key of ['hue.audioReactiveDesigns', 'hue.audioReactiveActiveDesignIds', 'hue.audioReactivePlaylist']) {
  try {
    if (localStorage.getItem(key) !== null) {
      console.warn(`[storage] "${key}" is obsolete (Huephoria data lives on the server) -- safe to delete, nothing reads it any more.`)
    }
  } catch {
  }
}

const NEW_RELIC_ENABLED_KEY = 'hue.newRelicEnabled'

export function loadNewRelicEnabled(): boolean {
  try {
    return localStorage.getItem(NEW_RELIC_ENABLED_KEY) === 'true'
  } catch {
    return false
  }
}

export function saveNewRelicEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(NEW_RELIC_ENABLED_KEY, String(enabled))
  } catch {
  }
}

const NEW_RELIC_CONFIG_KEY = 'hue.newRelicConfig'

export function loadNewRelicConfigText(): string {
  try {
    return localStorage.getItem(NEW_RELIC_CONFIG_KEY) ?? ''
  } catch {
    return ''
  }
}

export function saveNewRelicConfigText(json: string): void {
  try {
    localStorage.setItem(NEW_RELIC_CONFIG_KEY, json)
  } catch {
  }
}

const PAIRING_TOKEN_KEY = 'hue.pairingToken'

export function loadPairingToken(): string | null {
  try {
    return localStorage.getItem(PAIRING_TOKEN_KEY)
  } catch {
    return null
  }
}

export function savePairingToken(token: string): void {
  try {
    localStorage.setItem(PAIRING_TOKEN_KEY, token)
  } catch {
  }
}

export function clearPairingToken(): void {
  try {
    localStorage.removeItem(PAIRING_TOKEN_KEY)
  } catch {
  }
}
