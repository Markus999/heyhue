import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { listActionModules, type ActionModuleMetadata } from '../api/hueAutomations'
import { getSettings, updateSettings, type Settings } from '../api/hueSettings'
import { StressTestPanel } from './StressTestPanel'
import { PairingSecuritySettings } from './PairingSecuritySettings'
import { DualRangeSlider } from './DualRangeSlider'
import { DEFAULT_TERRAIN_SETTINGS, type TerrainSettings } from '../lib/musicTerrainCanvas'
import { musicSyncEngine } from '../lib/musicSyncEngine'
import { MIN_BPM as BEAT_TEMPO_MIN_BPM, MAX_BPM as BEAT_TEMPO_MAX_BPM } from '../lib/bpmDetector'
import { extractNewRelicSnippetConfig } from '../lib/newrelic'
import {
  DEFAULT_BEAT_BAND_RANGE,
  DEFAULT_BEAT_TEMPO_RANGE,
  loadBeatBandRange,
  loadBeatTempoRange,
  loadNewRelicConfigText,
  loadNewRelicEnabled,
  loadRoomBackgroundMode,
  loadSettingsTab,
  loadTerrainSettings,
  loadTheme,
  loadUnitSystem,
  saveNewRelicConfigText,
  saveNewRelicEnabled,
  saveRoomBackgroundMode,
  saveSettingsTab,
  saveTerrainSettings,
  saveTheme,
  saveUnitSystem,
  type BeatBandRange,
  type BeatTempoRange,
  type RoomBackgroundMode,
  type Theme,
  type UnitSystem,
} from '../lib/storage'

const SAVED_FLASH_MS = 1500

const BEAT_BAND_MIN_HZ = 20
const BEAT_BAND_MAX_HZ = 500
const MIN_BEAT_BAND_GAP_HZ = 10
const MIN_BEAT_TEMPO_GAP_BPM = 20

const SECRET_PLACEHOLDER = '••••••••••'
const isSecretPlaceholder = (value: unknown) => value === SECRET_PLACEHOLDER

function blankOutSecretPlaceholders(serviceConfig: Record<string, Record<string, string | boolean>>) {
  return Object.fromEntries(
    Object.entries(serviceConfig).map(([moduleId, moduleConfig]) => [
      moduleId,
      Object.fromEntries(Object.entries(moduleConfig).map(([key, value]) => [key, isSecretPlaceholder(value) ? '' : value])),
    ]),
  )
}

const THEME_OPTIONS: { id: Theme; label: string; icon: string }[] = [
  { id: 'light', label: 'Light', icon: '☀' },
  { id: 'auto', label: 'Auto', icon: '◐' },
  { id: 'dark', label: 'Dark', icon: '☾' },
  { id: 'filament', label: 'Filament', icon: '✦' },
  { id: 'blade-runner', label: 'Blade Runner', icon: '◈' },
  { id: 'synth', label: 'Synth', icon: '◉' },
]

type SettingsTab = 'general' | 'locale' | 'security' | 'services' | 'huephoria' | 'monitoring' | 'queue' | 'stressTest'

const SETTINGS_TABS: { id: SettingsTab; label: string }[] = [
  { id: 'general', label: 'General' },
  { id: 'locale', label: 'Locale' },
  { id: 'security', label: 'Security' },
  { id: 'services', label: 'Services' },
  { id: 'huephoria', label: 'Huephoria' },
  { id: 'monitoring', label: 'Monitoring' },
  { id: 'queue', label: 'Queue' },
  { id: 'stressTest', label: 'Stress Test' },
]

function applyTheme(theme: Theme) {
  if (theme === 'auto') {
    document.documentElement.removeAttribute('data-theme')
  } else {
    document.documentElement.setAttribute('data-theme', theme)
  }
}

interface SettingsViewProps {
  showFpsCounter: boolean
  onShowFpsCounterChange: (show: boolean) => void
  showQueueCounter: boolean
  onShowQueueCounterChange: (show: boolean) => void
  initialTab?: 'services'
  onInitialTabHandled?: () => void
}

export function SettingsView({
  showFpsCounter,
  onShowFpsCounterChange,
  showQueueCounter,
  onShowQueueCounterChange,
  initialTab,
  onInitialTabHandled,
}: SettingsViewProps) {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [savedFlash, setSavedFlash] = useState(false)
  const flashTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [activeTab, setActiveTab] = useState<SettingsTab>(() => {
    if (initialTab) return initialTab
    const saved = loadSettingsTab()
    return SETTINGS_TABS.some((tab) => tab.id === saved) ? (saved as SettingsTab) : 'general'
  })
  const changeTab = (id: SettingsTab) => {
    setActiveTab(id)
    saveSettingsTab(id)
  }
  useEffect(() => {
    if (!initialTab) return
    saveSettingsTab(initialTab)
    onInitialTabHandled?.()
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- one-shot on mount only, consuming the initial deep-link
  }, [])
  const [theme, setTheme] = useState<Theme>(loadTheme)
  const [unitSystem, setUnitSystem] = useState<UnitSystem>(loadUnitSystem)
  const [terrainSettings, setTerrainSettings] = useState<TerrainSettings>(loadTerrainSettings)
  const [beatBandRange, setBeatBandRange] = useState<BeatBandRange>(loadBeatBandRange)
  const [beatTempoRange, setBeatTempoRange] = useState<BeatTempoRange>(loadBeatTempoRange)
  const [roomBackgroundMode, setRoomBackgroundMode] = useState<RoomBackgroundMode>(loadRoomBackgroundMode)
  const [locationLat, setLocationLat] = useState('')
  const [locationLon, setLocationLon] = useState('')
  const [timezoneInput, setTimezoneInput] = useState('')
  const [bridgeQueueMaxConcurrent, setBridgeQueueMaxConcurrent] = useState('')
  const [bridgeQueueMinTimeMs, setBridgeQueueMinTimeMs] = useState('')
  const [nrBackendLicenseKey, setNrBackendLicenseKey] = useState('')
  const [nrBackendAppName, setNrBackendAppName] = useState('')
  const [nrFrontendEnabled, setNrFrontendEnabled] = useState(loadNewRelicEnabled)
  const [nrFrontendConfigText, setNrFrontendConfigText] = useState(loadNewRelicConfigText)
  const [nrFrontendConfigError, setNrFrontendConfigError] = useState<string | null>(null)
  const [nrFrontendSavedFlash, setNrFrontendSavedFlash] = useState(false)
  const [actionModules, setActionModules] = useState<ActionModuleMetadata[]>([])
  const [serviceConfigDraft, setServiceConfigDraft] = useState<Record<string, Record<string, string | boolean>>>({})
  const [selectedServiceModuleId, setSelectedServiceModuleId] = useState<string | null>(null)

  useEffect(() => {
    listActionModules()
      .then(setActionModules)
      .catch(() => {})
  }, [])

  useEffect(() => {
    getSettings()
      .then((loaded) => {
        setSettings(loaded)
        setLocationLat(loaded.homeLocation ? String(loaded.homeLocation.lat) : '')
        setLocationLon(loaded.homeLocation ? String(loaded.homeLocation.lon) : '')
        setTimezoneInput(loaded.timezone ?? '')
        setNrBackendLicenseKey(isSecretPlaceholder(loaded.newRelicLicenseKey) ? '' : loaded.newRelicLicenseKey)
        setNrBackendAppName(loaded.newRelicAppName)
        setServiceConfigDraft(blankOutSecretPlaceholders(loaded.actionModuleServiceConfig ?? {}))
        setBridgeQueueMaxConcurrent(String(loaded.bridgeQueueMaxConcurrent))
        setBridgeQueueMinTimeMs(String(loaded.bridgeQueueMinTimeMs))
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load settings.'))
  }, [])

  useEffect(() => () => {
    if (flashTimeoutRef.current) clearTimeout(flashTimeoutRef.current)
  }, [])

  const selectTheme = (next: Theme) => {
    setTheme(next)
    saveTheme(next)
    applyTheme(next)
  }

  const selectUnitSystem = (next: UnitSystem) => {
    setUnitSystem(next)
    saveUnitSystem(next)
  }

  const updateTerrainSetting = (patch: Partial<TerrainSettings>) => {
    const next = { ...terrainSettings, ...patch }
    setTerrainSettings(next)
    saveTerrainSettings(next)
  }

  const resetTerrainSettings = () => {
    setTerrainSettings(DEFAULT_TERRAIN_SETTINGS)
    saveTerrainSettings(DEFAULT_TERRAIN_SETTINGS)
  }

  const updateBeatBandRange = (patch: Partial<BeatBandRange>) => {
    let next = { ...beatBandRange, ...patch }
    if (patch.freqLo !== undefined) next = { ...next, freqHi: Math.max(next.freqHi, next.freqLo + MIN_BEAT_BAND_GAP_HZ) }
    if (patch.freqHi !== undefined) next = { ...next, freqLo: Math.min(next.freqLo, next.freqHi - MIN_BEAT_BAND_GAP_HZ) }
    setBeatBandRange(next)
    musicSyncEngine.setBeatBandRange(next)
  }

  const resetBeatBandRange = () => {
    setBeatBandRange(DEFAULT_BEAT_BAND_RANGE)
    musicSyncEngine.setBeatBandRange(DEFAULT_BEAT_BAND_RANGE)
  }

  const updateBeatTempoRange = (patch: Partial<BeatTempoRange>) => {
    let next = { ...beatTempoRange, ...patch }
    if (patch.minBpm !== undefined) next = { ...next, maxBpm: Math.max(next.maxBpm, next.minBpm + MIN_BEAT_TEMPO_GAP_BPM) }
    if (patch.maxBpm !== undefined) next = { ...next, minBpm: Math.min(next.minBpm, next.maxBpm - MIN_BEAT_TEMPO_GAP_BPM) }
    setBeatTempoRange(next)
    musicSyncEngine.setBeatTempoRange(next)
  }

  const resetBeatTempoRange = () => {
    setBeatTempoRange(DEFAULT_BEAT_TEMPO_RANGE)
    musicSyncEngine.setBeatTempoRange(DEFAULT_BEAT_TEMPO_RANGE)
  }

  const selectRoomBackgroundMode = (next: RoomBackgroundMode) => {
    setRoomBackgroundMode(next)
    saveRoomBackgroundMode(next)
  }

  const saveSetting = async (partial: Partial<Settings>) => {
    setSaving(true)
    try {
      setSettings(await updateSettings(partial))
      setError(null)
      setSavedFlash(true)
      if (flashTimeoutRef.current) clearTimeout(flashTimeoutRef.current)
      flashTimeoutRef.current = setTimeout(() => setSavedFlash(false), SAVED_FLASH_MS)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save setting.')
    } finally {
      setSaving(false)
    }
  }

  const toggleEventLogging = (enabled: boolean) => void saveSetting({ eventLoggingEnabled: enabled })

  const toggleActionModule = (moduleId: string, enabled: boolean) => {
    const current = settings?.disabledActionModules ?? []
    const next = enabled ? current.filter((id) => id !== moduleId) : [...current, moduleId]
    void saveSetting({ disabledActionModules: next })
  }

  const setServiceField = (moduleId: string, key: string, value: string | boolean) => {
    setServiceConfigDraft((prev) => ({ ...prev, [moduleId]: { ...prev[moduleId], [key]: value } }))
  }

  const setServiceFieldAndSave = (moduleId: string, key: string, value: boolean) => {
    const nextModuleConfig = { ...serviceConfigDraft[moduleId], [key]: value }
    setServiceConfigDraft((prev) => ({ ...prev, [moduleId]: nextModuleConfig }))
    void saveSetting({
      actionModuleServiceConfig: { ...(settings?.actionModuleServiceConfig ?? {}), [moduleId]: nextModuleConfig },
    })
  }

  const saveServiceConfig = (moduleId: string) => {
    const draft = serviceConfigDraft[moduleId] ?? {}
    const saved = settings?.actionModuleServiceConfig?.[moduleId] ?? {}
    const unchanged =
      Object.keys(draft).length === Object.keys(saved).length &&
      Object.entries(draft).every(([key, value]) => (isSecretPlaceholder(saved[key]) ? value === '' : saved[key] === value))
    if (unchanged) return
    void saveSetting({
      actionModuleServiceConfig: { ...(settings?.actionModuleServiceConfig ?? {}), [moduleId]: draft },
    })
  }

  const saveLocation = () => {
    const lat = Number(locationLat)
    const lon = Number(locationLon)
    if (!locationLat.trim() || !locationLon.trim() || Number.isNaN(lat) || Number.isNaN(lon)) {
      setError('Enter both latitude and longitude.')
      return
    }
    void saveSetting({ homeLocation: { lat, lon } })
  }

  const clearLocation = () => {
    setLocationLat('')
    setLocationLon('')
    void saveSetting({ homeLocation: null })
  }

  const saveQueueSettings = () => {
    const maxConcurrent = Number(bridgeQueueMaxConcurrent)
    const minTime = Number(bridgeQueueMinTimeMs)
    if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1 || !Number.isInteger(minTime) || minTime < 0) {
      setError('Max concurrent requests must be a whole number of at least 1; delay must be a whole number of at least 0.')
      return
    }
    void saveSetting({ bridgeQueueMaxConcurrent: maxConcurrent, bridgeQueueMinTimeMs: minTime })
  }

  const useBrowserLocation = () => {
    if (!navigator.geolocation) {
      setError('This browser has no geolocation support.')
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocationLat(pos.coords.latitude.toFixed(5))
        setLocationLon(pos.coords.longitude.toFixed(5))
        setError(null)
      },
      (err) => setError(`Failed to get location: ${err.message}`),
    )
  }

  const saveTimezone = () => void saveSetting({ timezone: timezoneInput.trim() || null })

  const detectTimezone = () => setTimezoneInput(Intl.DateTimeFormat().resolvedOptions().timeZone)

  const toggleNrBackendEnabled = (enabled: boolean) => void saveSetting({ newRelicEnabled: enabled })

  const saveNrBackendKeys = () =>
    void saveSetting({
      newRelicLicenseKey: nrBackendLicenseKey.trim(),
      newRelicAppName: nrBackendAppName.trim() || 'HeyHue Backend',
    })

  const toggleNrFrontendEnabled = (enabled: boolean) => {
    setNrFrontendEnabled(enabled)
    saveNewRelicEnabled(enabled)
  }

  const saveNrFrontendConfig = () => {
    let trimmed = nrFrontendConfigText.trim()
    if (trimmed) {
      try {
        JSON.parse(trimmed)
      } catch {
        const extracted = extractNewRelicSnippetConfig(trimmed)
        if (!extracted) {
          setNrFrontendConfigError(
            "Couldn't read that as JSON or as New Relic's own copy-paste snippet -- paste either one as-is.",
          )
          return
        }
        trimmed = extracted
        setNrFrontendConfigText(extracted)
      }
    }
    setNrFrontendConfigError(null)
    saveNewRelicConfigText(trimmed)
    setNrFrontendSavedFlash(true)
    setTimeout(() => setNrFrontendSavedFlash(false), SAVED_FLASH_MS)
  }

  return (
    <div>
      {error && <p role="alert">{error}</p>}

      <div className="box-tabs">
        {SETTINGS_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={activeTab === tab.id ? 'active' : undefined}
            onClick={() => changeTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="content-box">
        <div className="settings-tab-content">
          {activeTab === 'general' && (
            <>
              <div className="settings-row">
                <div
                  className="theme-switch"
                  role="group"
                  aria-label="Theme"
                  style={
                    {
                      '--theme-switch-index': THEME_OPTIONS.findIndex((o) => o.id === theme),
                      '--theme-switch-count': THEME_OPTIONS.length,
                    } as CSSProperties
                  }
                >
                  <span className="theme-switch-pill" aria-hidden="true" />
                  {THEME_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={theme === opt.id ? 'active' : undefined}
                      aria-pressed={theme === opt.id}
                      onClick={() => selectTheme(opt.id)}
                    >
                      <span className="theme-switch-icon" aria-hidden="true">
                        {opt.icon}
                      </span>
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <p className="field-hint settings-intro">
                "Auto" follows this device's system setting. Light/Dark override that here only -- like the
                other settings on this page, it's per-device, not synced anywhere.
              </p>

              <div className="settings-row">
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    name="settings-show-fps-counter"
                    checked={showFpsCounter}
                    onChange={(e) => onShowFpsCounterChange(e.target.checked)}
                  />
                  Show FPS counter in toolbar
                </label>
              </div>
              <p className="field-hint settings-intro">
                A live frames/sec readout, to the left of the power consumption total -- handy for checking
                whether a tab feels sluggish because of an actual frame-rate drop (e.g. suspected impact from
                Overview's animated room background colors) or just the speed of a transition itself. Counts
                real rendered frames regardless of which tab is open, so it stays comparable across tabs.
                Per-device, like the theme above.
              </p>

              {settings && (
                <div className="settings-row">
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      name="settings-event-logging-enabled"
                      checked={settings.eventLoggingEnabled}
                      disabled={saving}
                      onChange={(e) => void toggleEventLogging(e.target.checked)}
                    />
                    Enable event logging
                  </label>
                  {savedFlash && <span className="settings-saved">Saved</span>}
                </div>
              )}
              <p className="field-hint settings-intro">
                When on, the backend logs every event it sees to its local database, regardless of whether
                any automations match -- see "View logged events" on the Event stream tab. Turning this off also
                lets the engine drop its connection to the bridge entirely if you have no enabled automations
                either, freeing up one of the bridge's limited concurrent connections.
              </p>
            </>
          )}

          {activeTab === 'locale' && (
            <>
              <h4>Units</h4>
              <div className="settings-row">
                <label className="checkbox-row">
                  <input
                    type="radio"
                    name="settings-unit-system"
                    checked={unitSystem === 'metric'}
                    onChange={() => selectUnitSystem('metric')}
                  />
                  Metric (m, m², °C)
                </label>
                <label className="checkbox-row">
                  <input
                    type="radio"
                    name="settings-unit-system"
                    checked={unitSystem === 'imperial'}
                    onChange={() => selectUnitSystem('imperial')}
                  />
                  Imperial (ft, ft², °F)
                </label>
              </div>
              <p className="field-hint settings-intro">
                How every room length/area/height displays and gets typed in on the Overview tab's
                canvas and its "Add room" dialog -- the ruler, the shape editor's wall-length
                labels, a room's own dimensions, all of it -- plus a HeyHue-native
                scene's own sensorThreshold modifier, when its field is temperature (Scenes tab).
                Rooms stay stored in meters and a temperature modifier's own value stays stored in
                Celsius either way, only the number you see/type converts. Per-device, like the
                theme above -- pick whichever makes sense on this device, independent of any other.
              </p>

              <h4>Time format</h4>
              <div className="settings-row">
                <label className="checkbox-row">
                  <input
                    type="radio"
                    name="settings-time-format"
                    checked={(settings?.timeFormat ?? '24h') === '24h'}
                    onChange={() => void saveSetting({ timeFormat: '24h' })}
                  />
                  24-hour (14:05)
                </label>
                <label className="checkbox-row">
                  <input
                    type="radio"
                    name="settings-time-format"
                    checked={settings?.timeFormat === '12h'}
                    onChange={() => void saveSetting({ timeFormat: '12h' })}
                  />
                  AM/PM (2:05 PM)
                </label>
              </div>
              <p className="field-hint settings-intro">
                How clock times display app-wide, e.g. the switch button editor's time-based-light slot
                picker. Server-side, like the settings below, not per-device.
              </p>

              <h4>Location &amp; time zone</h4>
              <p className="field-hint settings-intro">
                Powers the "On a schedule" automation trigger's Sunrise/Sunset options (computed locally, not
                read from the bridge -- it has never been observed exposing a sunrise time at all). Server-side,
                like the settings above, not per-device.
              </p>
              <div className="settings-row">
                <label className="field">
                  <span>Latitude</span>
                  <input
                    type="number"
                    name="settings-location-lat"
                    value={locationLat}
                    onChange={(e) => setLocationLat(e.target.value)}
                    placeholder="52.52"
                    step="any"
                  />
                </label>
                <label className="field">
                  <span>Longitude</span>
                  <input
                    type="number"
                    name="settings-location-lon"
                    value={locationLon}
                    onChange={(e) => setLocationLon(e.target.value)}
                    placeholder="13.40"
                    step="any"
                  />
                </label>
              </div>
              <div className="header-button-row settings-button-row">
                <button type="button" onClick={useBrowserLocation}>
                  Use this device's location
                </button>
                <button type="button" onClick={saveLocation} disabled={saving}>
                  Save location
                </button>
                {settings?.homeLocation && (
                  <button type="button" className="button-danger" onClick={clearLocation} disabled={saving}>
                    Clear
                  </button>
                )}
              </div>

              <label className="field">
                <span>Timezone override (optional)</span>
                <input
                  type="text"
                  name="settings-timezone"
                  value={timezoneInput}
                  onChange={(e) => setTimezoneInput(e.target.value)}
                  placeholder={Intl.DateTimeFormat().resolvedOptions().timeZone}
                />
              </label>
              <p className="field-hint">
                Leave blank to use the backend's own host timezone (currently appears to be{' '}
                <code>{Intl.DateTimeFormat().resolvedOptions().timeZone}</code> in this browser -- the backend
                may differ if it runs elsewhere, e.g. a container set to UTC). Only matters for schedule-native
                automations.
              </p>
              <div className="header-button-row settings-button-row">
                <button type="button" onClick={detectTimezone}>
                  Use this browser's timezone
                </button>
                <button type="button" onClick={saveTimezone} disabled={saving}>
                  Save timezone
                </button>
                {savedFlash && <span className="settings-saved">Saved</span>}
              </div>
            </>
          )}

          {activeTab === 'security' && <PairingSecuritySettings />}

          {activeTab === 'services' && (
            <>
              {actionModules.length === 0 ? (
                <p className="field-hint">No action modules registered.</p>
              ) : (
                (() => {
                  const activeModuleId = selectedServiceModuleId ?? actionModules[0].id
                  const activeModule = actionModules.find((module) => module.id === activeModuleId) ?? actionModules[0]
                  const serviceFields = activeModule.configSchema.filter((field) => field.scope === 'service')
                  const checkboxFields = serviceFields.filter((field) => field.type === 'boolean')
                  const inputFields = serviceFields.filter((field) => field.type !== 'boolean')
                  const enabled = !(settings?.disabledActionModules ?? []).includes(activeModule.id)
                  return (
                    <>
                      <div className="tile-button-row">
                        {actionModules.map((module) => (
                          <button
                            key={module.id}
                            type="button"
                            className={`tile-button${module.id === activeModule.id ? ' active' : ''}`}
                            onClick={() => setSelectedServiceModuleId(module.id)}
                          >
                            {module.label}
                          </button>
                        ))}
                      </div>
                      <div key={activeModule.id}>
                        <label className="checkbox-row">
                          <input
                            type="checkbox"
                            name={`settings-action-module-${activeModule.id}`}
                            checked={enabled}
                            disabled={saving}
                            onChange={(e) => toggleActionModule(activeModule.id, e.target.checked)}
                          />
                          Enable
                        </label>
                        <p className="field-hint settings-intro">
                          An enabled service shows up in an automation's own Action picker -- disable it so
                          unused services don't clutter the list. Unticking doesn't delete anything or stop an
                          automation that already uses this service.
                        </p>
                        {checkboxFields.map((field) => (
                          <label className="checkbox-row" key={field.key}>
                            <input
                              type="checkbox"
                              name={`settings-service-${activeModule.id}-${field.key}`}
                              checked={Boolean(serviceConfigDraft[activeModule.id]?.[field.key])}
                              disabled={saving}
                              onChange={(e) => setServiceFieldAndSave(activeModule.id, field.key, e.target.checked)}
                            />
                            {field.label}
                          </label>
                        ))}

                        <div className="service-config-layout">
                          <div className="service-config-fields">
                            {inputFields.map((field) => (
                              <label className="field" key={field.key}>
                                <span>{field.label}</span>
                                <input
                                  type={field.type === 'secret' ? 'password' : field.type === 'url' ? 'url' : 'text'}
                                  name={`settings-service-${activeModule.id}-${field.key}`}
                                  autoComplete="new-password"
                                  value={(serviceConfigDraft[activeModule.id]?.[field.key] as string) ?? ''}
                                  onChange={(e) => setServiceField(activeModule.id, field.key, e.target.value)}
                                  onBlur={() => saveServiceConfig(activeModule.id)}
                                  placeholder={
                                    field.type === 'secret' && isSecretPlaceholder(settings?.actionModuleServiceConfig?.[activeModule.id]?.[field.key])
                                      ? 'Already set -- leave blank to keep it'
                                      : field.placeholder
                                  }
                                />
                              </label>
                            ))}
                            {savedFlash && <span className="settings-saved">Saved</span>}
                          </div>
                          {activeModule.setupHint && (
                            <p className="field-hint service-config-help">
                              {activeModule.setupHint}
                              {activeModule.setupUrl && (
                                <>
                                  {' '}
                                  <a href={activeModule.setupUrl} target="_blank" rel="noreferrer">
                                    Get started
                                  </a>
                                </>
                              )}
                            </p>
                          )}
                        </div>
                      </div>
                    </>
                  )
                })()
              )}
            </>
          )}

          {activeTab === 'huephoria' && (
            <>
              <h4>Entertainment Area</h4>
              <label className="field">
                <span>Room background</span>
                <select
                  name="settings-room-background-mode"
                  data-help-key="room-background-mode"
                  value={roomBackgroundMode}
                  onChange={(e) => selectRoomBackgroundMode(e.target.value as RoomBackgroundMode)}
                >
                  <option value="default">Default</option>
                  <option value="spectrum">Spectrum</option>
                  <option value="terrain">Terrain</option>
                  <option value="meter">Output meter</option>
                  <option value="lights">Lights</option>
                  <option value="placement">Placement</option>
                  <option value="wave">Wave</option>
                </select>
              </label>

              <h4>Beat detection</h4>
              <p className="field-hint settings-intro">
                Which frequency band the Playlist tab's tempo estimate is actually computed from --
                20-150Hz (a typical kick-drum/bass-line range) by default. A wrong range is a real cause
                of bad tempo reads on some songs: if the music's rhythmically dominant energy sits
                outside this band, the detector locks onto whatever faint repetition IS in range instead,
                which often reads as "much faster" or "half" of the real tempo. Takes effect immediately,
                even mid-playback -- try narrowing or shifting it while a misdetected song is playing.
              </p>
              <label className="field">
                <span>Frequency range</span>
                <DualRangeSlider
                  min={BEAT_BAND_MIN_HZ}
                  max={BEAT_BAND_MAX_HZ}
                  step={5}
                  minGap={MIN_BEAT_BAND_GAP_HZ}
                  lo={beatBandRange.freqLo}
                  hi={beatBandRange.freqHi}
                  onChange={(freqLo, freqHi) => updateBeatBandRange({ freqLo, freqHi })}
                />
                <span className="field-hint">
                  {beatBandRange.freqLo} - {beatBandRange.freqHi} Hz
                </span>
              </label>
              <div className="settings-row">
                <button type="button" className="bridge-button" onClick={resetBeatBandRange}>
                  Reset to defaults
                </button>
              </div>

              <p className="field-hint settings-intro">
                How wide a BPM window the tempo estimate is allowed to search -- 60-200 by default. A
                narrower window isn't just "fewer wrong guesses": a candidate tempo's own half/third-tempo
                "ghost" readings only compete with it at all if they ALSO fall inside this window, so
                excluding the low end in particular rules out a whole class of wrong answers. If you know roughly what tempo a track should be, narrow this around it.
              </p>
              <label className="field">
                <span>Tempo range</span>
                <DualRangeSlider
                  min={BEAT_TEMPO_MIN_BPM}
                  max={BEAT_TEMPO_MAX_BPM}
                  step={5}
                  minGap={MIN_BEAT_TEMPO_GAP_BPM}
                  lo={beatTempoRange.minBpm}
                  hi={beatTempoRange.maxBpm}
                  onChange={(minBpm, maxBpm) => updateBeatTempoRange({ minBpm, maxBpm })}
                />
                <span className="field-hint">
                  {beatTempoRange.minBpm} - {beatTempoRange.maxBpm} BPM
                </span>
              </label>
              <div className="settings-row">
                <button type="button" className="bridge-button" onClick={resetBeatTempoRange}>
                  Reset to defaults
                </button>
              </div>

              <h4>Terrain analyzer</h4>
              <p className="field-hint settings-intro">
                How the "Designs" tab's spatial map (the little colored-terrain preview) renders active
                lights as peaks. Distinct spikes for nearby lights and a smooth, connected "terrain" look
                are a tradeoff -- tune these to taste. Per-device, like the theme above.
              </p>
              <label className="field">
                <span>Spike spread</span>
                <input
                  type="range"
                  name="settings-terrain-sigma"
                  min={0.1}
                  max={0.5}
                  step={0.01}
                  value={terrainSettings.sigma}
                  onChange={(e) => updateTerrainSetting({ sigma: Number(e.target.value) })}
                />
                <span className="field-hint">
                  {terrainSettings.sigma.toFixed(2)} -- smaller gives sharper, more isolated spikes; larger
                  blends neighboring lights into smoother, more connected hills.
                </span>
              </label>
              <label className="field">
                <span>Peak blending</span>
                <input
                  type="range"
                  name="settings-terrain-peak-blend"
                  min={0}
                  max={1}
                  step={0.05}
                  value={terrainSettings.peakBlend}
                  onChange={(e) => updateTerrainSetting({ peakBlend: Number(e.target.value) })}
                />
                <span className="field-hint">
                  {Math.round(terrainSettings.peakBlend * 100)}% -- 0% keeps nearby lights as separate peaks
                  (the default); 100% lets them stack into one taller, merged hill.
                </span>
              </label>
              <label className="field">
                <span>Terrain height</span>
                <input
                  type="range"
                  name="settings-terrain-height-scale"
                  min={0.3}
                  max={1.5}
                  step={0.05}
                  value={terrainSettings.heightScale}
                  onChange={(e) => updateTerrainSetting({ heightScale: Number(e.target.value) })}
                />
                <span className="field-hint">{terrainSettings.heightScale.toFixed(2)}×</span>
              </label>
              <label className="field">
                <span>Terrain detail</span>
                <input
                  type="range"
                  name="settings-terrain-grid-steps"
                  min={16}
                  max={50}
                  step={2}
                  value={terrainSettings.gridSteps}
                  onChange={(e) => updateTerrainSetting({ gridSteps: Number(e.target.value) })}
                />
                <span className="field-hint">
                  {terrainSettings.gridSteps} -- higher looks smoother but costs more to render each frame.
                </span>
              </label>
              <div className="settings-row">
                <button type="button" className="bridge-button" onClick={resetTerrainSettings}>
                  Reset to defaults
                </button>
              </div>
            </>
          )}

          {activeTab === 'monitoring' && (
            <>
              <p className="field-hint settings-intro">
                Optional New Relic error/performance monitoring -- genuinely optional at the dependency
                level too (neither agent package is installed by default, see
                documentation/setup/new-relic.md). Off by default either way. A change below only takes
                effect the next time it's actually (re)loaded -- the frontend agent on your next page
                reload, the backend agent on its next restart -- neither can be enabled/disabled live
                while already running.
              </p>

              <h4>Backend (server)</h4>
              {settings && (
                <div className="settings-row">
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      name="settings-newrelic-backend-enabled"
                      checked={settings.newRelicEnabled}
                      disabled={saving}
                      onChange={(e) => void toggleNrBackendEnabled(e.target.checked)}
                    />
                    Enable backend monitoring
                  </label>
                  {savedFlash && <span className="settings-saved">Saved</span>}
                </div>
              )}
              <label className="field">
                <span>License key</span>
                <input
                  type="password"
                  name="settings-newrelic-backend-license-key"
                  autoComplete="new-password"
                  value={nrBackendLicenseKey}
                  onChange={(e) => setNrBackendLicenseKey(e.target.value)}
                  placeholder={
                    isSecretPlaceholder(settings?.newRelicLicenseKey) ? 'Already set -- leave blank to keep it' : "your account's real ingest license key"
                  }
                />
              </label>
              <label className="field">
                <span>App name</span>
                <input
                  type="text"
                  name="settings-newrelic-backend-app-name"
                  value={nrBackendAppName}
                  onChange={(e) => setNrBackendAppName(e.target.value)}
                  placeholder="HeyHue Backend"
                />
              </label>
              <div className="header-button-row settings-button-row">
                <button type="button" onClick={saveNrBackendKeys} disabled={saving}>
                  Save backend keys
                </button>
              </div>
              <p className="field-hint settings-intro">
                Not the same key type as the frontend's own Browser agent below -- this is the account's
                real ingest license key (Account settings → API keys in New Relic), not the "NRJS-..." one.
              </p>

              <h4>Frontend (browser)</h4>
              <div className="settings-row">
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    name="settings-newrelic-frontend-enabled"
                    checked={nrFrontendEnabled}
                    onChange={(e) => toggleNrFrontendEnabled(e.target.checked)}
                  />
                  Enable frontend monitoring
                </label>
              </div>
              <label className="field">
                <span>Browser agent config (JSON)</span>
                <p className="field-hint">
                  Paste New Relic's own copy-paste {'<script>'} snippet exactly as given, or the plain
                  {' '}
                  {'{info, init, loader_config}'} JSON -- either works, saving converts a snippet to the JSON shown here.
                </p>
                <textarea
                  name="settings-newrelic-frontend-config"
                  value={nrFrontendConfigText}
                  onChange={(e) => setNrFrontendConfigText(e.target.value)}
                  placeholder={'{\n  "info": { ... },\n  "init": { ... },\n  "loader_config": { ... }\n}'}
                  spellCheck={false}
                />
              </label>
              {nrFrontendConfigError && (
                <p role="alert" className="field">
                  {nrFrontendConfigError}
                </p>
              )}
              <div className="header-button-row settings-button-row">
                <button type="button" onClick={saveNrFrontendConfig}>
                  Save frontend config
                </button>
                {nrFrontendSavedFlash && <span className="settings-saved">Saved</span>}
              </div>
              <p className="field-hint settings-intro">
                Paste the whole config object New Relic's dashboard gives you when you create a Browser
                app (the one with top-level <code>info</code>/<code>init</code>/<code>loader_config</code>
                keys) -- not re-typed field by field. Per-device, like the theme above, not synced
                anywhere.
              </p>
            </>
          )}

          {activeTab === 'queue' && (
            <>
              <div className="settings-row">
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    name="settings-show-queue-counter"
                    checked={showQueueCounter}
                    onChange={(e) => onShowQueueCounterChange(e.target.checked)}
                  />
                  Show request queue in toolbar
                </label>
              </div>
              <p className="field-hint settings-intro">
                How many requests to the bridge are currently queued/in flight, right now -- click it for
                the full breakdown (each request, its priority, how long it's waited). Local mode only;
                Remote mode's traffic doesn't go through this queue at all. Per-device, like the FPS counter
                on the General tab.
              </p>

              <h4>Request pacing</h4>
              <label className="field">
                <span>Max concurrent requests (per bridge)</span>
                <input
                  type="number"
                  name="settings-bridge-queue-max-concurrent"
                  className="no-spinner-number"
                  min={1}
                  step={1}
                  value={bridgeQueueMaxConcurrent}
                  onChange={(e) => setBridgeQueueMaxConcurrent(e.target.value)}
                />
              </label>
              <label className="field">
                <span>Minimum delay between requests (ms)</span>
                <input
                  type="number"
                  name="settings-bridge-queue-min-time"
                  className="no-spinner-number"
                  min={0}
                  step={10}
                  value={bridgeQueueMinTimeMs}
                  onChange={(e) => setBridgeQueueMinTimeMs(e.target.value)}
                />
              </label>
              <div className="header-button-row settings-button-row">
                <button type="button" onClick={saveQueueSettings} disabled={saving}>
                  Save
                </button>
                {savedFlash && <span className="settings-saved">Saved</span>}
              </div>
              <p className="field-hint settings-intro">
                How many requests to a given bridge the backend allows in flight at once, and the minimum
                gap between them -- applies to every browser tab and person using this bridge, immediately,
                no restart needed (not per-device like the toggle above). Lower is gentler on the bridge but
                slower to load a data-heavy form (e.g. a motion sensor's own edit dialog). If a bridge is
                struggling, try 1 request at a time.
              </p>
            </>
          )}

          {activeTab === 'stressTest' && <StressTestPanel />}
        </div>
      </div>
    </div>
  )
}
