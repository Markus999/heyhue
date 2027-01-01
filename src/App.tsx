import { useEffect, useMemo, useState } from 'react'
import { AutomationsPanel } from './components/AutomationsPanel'
import { BridgeOverlay } from './components/BridgeOverlay'
import { ErrorBoundary } from './components/ErrorBoundary'
import { EntertainmentView } from './components/EntertainmentView'
import { EventStreamView } from './components/EventStreamView'
import { FpsCounter } from './components/FpsCounter'
import { AutomationOverlay } from './components/AutomationOverlay'
import { HelpModeOverlay } from './components/HelpModeOverlay'
import { QueueCounter } from './components/QueueCounter'
import { GroupsView } from './components/GroupsView'
import { HelpView } from './components/HelpView'
import { HuephoriaView } from './components/HuephoriaView'
import { OverviewView } from './components/OverviewView'
import { checkForBridgeChanges, type BridgeChangesSummary } from './api/hueBridgeChanges'
import { BridgeChangesOverlay } from './components/BridgeChangesOverlay'
import { PowerOverlay } from './components/PowerOverlay'
import { LightSensitivityNoticeOverlay } from './components/LightSensitivityNoticeOverlay'
import { TelegramBotErrorNotice } from './components/TelegramBotErrorNotice'
import { ScenesView } from './components/ScenesView'
import { SettingsView } from './components/SettingsView'
import { ApiSandboxView } from './components/ApiSandboxView'
import { UpdatesView } from './components/UpdatesView'
import { useBridgeConfig } from './hooks/useBridgeConfig'
import { useBridgeState } from './hooks/useBridgeState'
import { usePowerRefreshTrigger } from './hooks/usePowerRefreshTrigger'
import { useRemoteBridge } from './hooks/useRemoteBridge'
import { getCurrentBridgeId, type BridgeSource } from './lib/bridgeSource'
import { subscribeQueueBusy } from './lib/bridgeQueueStatus'
import { bridgeWattage, estimateTotalKWh, manualEntriesKWh, type V1Light } from './lib/powerEstimate'
import { listManualPowerEntries } from './api/huePowerEntries'
import {
  dismissLightSensitivityNotice,
  loadConnectionMode,
  loadContentSection,
  loadLightSensitivityNoticeDismissed,
  loadShowFpsCounter,
  loadShowQueueCounter,
  saveConnectionMode,
  saveContentSection,
  saveShowFpsCounter,
  saveShowQueueCounter,
  type ConnectionMode,
} from './lib/storage'

const CONTENT_SECTIONS = [
  { id: 'overview', label: 'Overview' },
  { id: 'updates', label: 'Devices' },
  { id: 'groups', label: 'Groups' },
  { id: 'scenes', label: 'Scenes' },
  { id: 'automations', label: 'Automations' },
  { id: 'entertainment', label: 'Entertainment' },
  { id: 'huephoria', label: 'Huephoria' },
  { id: 'eventStream', label: 'EventStream' },
  { id: 'apiSandbox', label: 'API Sandbox' },
  { id: 'help', label: 'Help' },
  { id: 'settings', label: 'Settings' },
] as const

type ContentSection = (typeof CONTENT_SECTIONS)[number]['id']

function loadInitialSection(): ContentSection {
  const stored = loadContentSection()
  return CONTENT_SECTIONS.some((s) => s.id === stored) ? (stored as ContentSection) : 'overview'
}

function App() {
  const [section, setSection] = useState<ContentSection>(loadInitialSection)
  const [mode, setMode] = useState<ConnectionMode>(loadConnectionMode)
  const { config, setConfig, forget, registering } = useBridgeConfig()
  const remote = useRemoteBridge()
  const [navOpen, setNavOpen] = useState(false)
  const [bridgeOverlayOpen, setBridgeOverlayOpen] = useState(false)
  const [powerOverlayOpen, setPowerOverlayOpen] = useState(false)
  const [lightSensitivityNoticeOpen, setLightSensitivityNoticeOpen] = useState(() => !loadLightSensitivityNoticeDismissed())
  const [helpModeActive, setHelpModeActive] = useState(false)
  const [bridgeChangesSummary, setBridgeChangesSummary] = useState<BridgeChangesSummary | null>(null)
  const [showFpsCounter, setShowFpsCounter] = useState<boolean>(loadShowFpsCounter)
  const [showQueueCounter, setShowQueueCounter] = useState<boolean>(loadShowQueueCounter)

  const [queueBusy, setQueueBusy] = useState(false)
  useEffect(() => subscribeQueueBusy(setQueueBusy), [])
  const [overviewFocusRequest, setOverviewFocusRequest] = useState<{
    bridgeRoomId: string | null
    deviceId: string
    nonce: number
  } | null>(null)

  const [huephoriaFocusRequest, setHuephoriaFocusRequest] = useState<{ configId: string; nonce: number } | null>(null)

  const [apiSandboxRequest, setApiSandboxRequest] = useState<{
    resource: string
    id?: string
    nonce: number
  } | null>(null)

  const [settingsInitialTab, setSettingsInitialTab] = useState<'services' | undefined>(undefined)

  const source: BridgeSource | null = useMemo(() => {
    if (mode === 'local') {
      return config && !registering ? { kind: 'local', bridgeIp: config.bridgeIp } : null
    }
    return remote.status?.connected ? { kind: 'remote' } : null
  }, [mode, config, registering, remote.status])

  const { data, loading, error: bridgeStateError, refetch } = useBridgeState(source)

  const [currentBridgeId, setCurrentBridgeId] = useState<string | null>(null)
  useEffect(() => {
    if (!source || source.kind !== 'local') {
      // oxlint-disable-next-line react/set-state-in-effect -- resetting to null when there's no local source is intentional here
      setCurrentBridgeId(null)
      return
    }
    let cancelled = false
    void getCurrentBridgeId(source).then((id) => {
      if (!cancelled) setCurrentBridgeId(id)
    })
    return () => {
      cancelled = true
    }
  }, [source])

  useEffect(() => {
    if (!currentBridgeId) return
    let cancelled = false
    checkForBridgeChanges(currentBridgeId)
      .then((result) => {
        if (cancelled) return
        if (result.versionChanges.length > 0 || result.endpointsChanged) setBridgeChangesSummary(result)
      })
      .catch((err) => {
        console.error('[heyhue] automatic change check failed:', err)
      })
    return () => {
      cancelled = true
    }
  }, [currentBridgeId])

  const bridgeConnectionStatus: 'connected' | 'unreachable' | 'connecting' | 'none' = !source
    ? 'none'
    : bridgeStateError
      ? 'unreachable'
      : data
        ? 'connected'
        : 'connecting'
  const eventStream = usePowerRefreshTrigger(source, refetch)

  const sourceKey = source
    ? source.kind === 'local'
      ? `local:${source.bridgeIp}`
      : 'remote'
    : 'none'

  const lights = data?.lights as Record<string, V1Light> | undefined
  const bridgeModelId = (data?.config as { modelid?: string } | undefined)?.modelid
  const [manualPowerKWh, setManualPowerKWh] = useState(0)
  useEffect(() => {
    if (powerOverlayOpen) return
    void listManualPowerEntries().then((entries) => setManualPowerKWh(manualEntriesKWh(entries)))
  }, [powerOverlayOpen])
  const totalKWh = lights ? estimateTotalKWh(lights) + manualPowerKWh + bridgeWattage(bridgeModelId) / 1000 : null

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect
    setBridgeOverlayOpen(!source)
  }, [source])

  const selectMode = (next: ConnectionMode) => {
    setMode(next)
    saveConnectionMode(next)
  }

  const selectShowFpsCounter = (next: boolean) => {
    setShowFpsCounter(next)
    saveShowFpsCounter(next)
  }

  const selectShowQueueCounter = (next: boolean) => {
    setShowQueueCounter(next)
    saveShowQueueCounter(next)
  }

  const selectSection = (id: ContentSection) => {
    setSection(id)
    saveContentSection(id)
    setNavOpen(false)
  }

  const requestOverviewPositioning = (input: { bridgeRoomId: string | null; deviceId: string }) => {
    setOverviewFocusRequest({ ...input, nonce: Date.now() })
    selectSection('overview')
  }

  const requestHuephoria = (configId: string) => {
    setHuephoriaFocusRequest({ configId, nonce: Date.now() })
    selectSection('huephoria')
  }

  const requestEntertainment = () => {
    selectSection('entertainment')
  }

  const requestApiSandbox = (input: { resource: string; id?: string }) => {
    setApiSandboxRequest({ ...input, nonce: Date.now() })
    selectSection('apiSandbox')
  }

  const requestServiceSettings = () => {
    setSettingsInitialTab('services')
    selectSection('settings')
  }

  return (
    <div className="layout">
      <AutomationOverlay />
      <header className="app-toolbar">
        <button
          type="button"
          className="hamburger-button"
          aria-label={navOpen ? 'Close menu' : 'Open menu'}
          aria-expanded={navOpen}
          onClick={() => setNavOpen((v) => !v)}
        >
          <span className="hamburger-icon" aria-hidden="true" />
        </button>
        <h1>
          <img src="/favicon.png" alt="" className="app-logo-icon" />
          HeyHue
        </h1>
        <div className="app-toolbar-actions">
          {showFpsCounter && <FpsCounter />}
          {showQueueCounter && <QueueCounter bridgeIp={source?.kind === 'local' ? source.bridgeIp : null} />}
          {queueBusy && (
            <span className="bridge-queue-busy" data-help-key="toolbar-bridge-busy">
              Bridge is busy…
            </span>
          )}
          {totalKWh !== null && (
            <button
              type="button"
              className="bridge-button"
              data-help-key="toolbar-kwh"
              onClick={() => setPowerOverlayOpen(true)}
            >
              {totalKWh.toFixed(3)} <span className="toolbar-badge-unit">kWh</span>
            </button>
          )}
          <button
            type="button"
            className="bridge-button"
            data-help-key="toolbar-bridge-status"
            onClick={() => setBridgeOverlayOpen(true)}
            title={
              bridgeConnectionStatus === 'unreachable'
                ? 'Paired, but the bridge is not reachable right now'
                : bridgeConnectionStatus === 'connected'
                  ? 'Connected'
                  : bridgeConnectionStatus === 'connecting'
                    ? 'Connecting…'
                    : 'No bridge connected'
            }
          >
            <span
              className={`bridge-status-dot${bridgeConnectionStatus === 'connected' ? ' connected' : bridgeConnectionStatus === 'unreachable' ? ' error' : ''}`}
              aria-hidden="true"
            />
            Bridge
          </button>
        </div>
      </header>

      <nav className={`content-nav${navOpen ? ' open' : ''}`}>
        <div className="content-nav-tabs">
          {CONTENT_SECTIONS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              className={section === id ? 'active' : undefined}
              onClick={() => selectSection(id)}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            className={helpModeActive ? 'active' : undefined}
            aria-pressed={helpModeActive}
            title="Help mode -- tap a highlighted field to learn more"
            onClick={() => setHelpModeActive((v) => !v)}
          >
            ?
          </button>
        </div>
      </nav>

      <section className="content">
        <ErrorBoundary key={section} viewOnly>
          {section === 'help' ? (
            <HelpView />
          ) : section === 'settings' ? (
            <SettingsView
              showFpsCounter={showFpsCounter}
              onShowFpsCounterChange={selectShowFpsCounter}
              showQueueCounter={showQueueCounter}
              onShowQueueCounterChange={selectShowQueueCounter}
              initialTab={settingsInitialTab}
              onInitialTabHandled={() => setSettingsInitialTab(undefined)}
            />
          ) : source ? (
            section === 'overview' ? (
              <OverviewView
                key={sourceKey}
                source={source}
                streamEntries={eventStream.entries}
                focusRequest={overviewFocusRequest}
                onFocusHandled={() => setOverviewFocusRequest(null)}
              />
            ) : section === 'updates' ? (
              <UpdatesView
                key={sourceKey}
                source={source}
                bridgeData={data}
                onBridgeDataChanged={refetch}
                onRequestApiSandbox={requestApiSandbox}
              />
            ) : section === 'groups' ? (
              <GroupsView key={sourceKey} source={source} onRequestApiSandbox={requestApiSandbox} />
            ) : section === 'scenes' ? (
              <ScenesView key={sourceKey} source={source} onRequestApiSandbox={requestApiSandbox} />
            ) : section === 'automations' ? (
              <AutomationsPanel
                source={source}
                onRequestApiSandbox={requestApiSandbox}
                onRequestServiceSettings={requestServiceSettings}
              />
            ) : section === 'entertainment' ? (
              <EntertainmentView
                key={sourceKey}
                source={source}
                onRequestOverviewPositioning={requestOverviewPositioning}
                onRequestApiSandbox={requestApiSandbox}
                onRequestHuephoria={requestHuephoria}
              />
            ) : section === 'huephoria' ? (
              <HuephoriaView
                key={sourceKey}
                source={source}
                focusRequest={huephoriaFocusRequest}
                onFocusHandled={() => setHuephoriaFocusRequest(null)}
                onRequestEntertainment={requestEntertainment}
                streamEntries={eventStream.entries}
              />
            ) : section === 'eventStream' ? (
              <EventStreamView
                key={sourceKey}
                entries={eventStream.entries}
                connected={eventStream.connected}
                unsupported={eventStream.unsupported}
                onNavigateToAutomations={() => setSection('automations')}
              />
            ) : section === 'apiSandbox' ? (
              <ApiSandboxView
                key={sourceKey}
                source={source}
                prefillRequest={apiSandboxRequest}
                onPrefillHandled={() => setApiSandboxRequest(null)}
              />
            ) : (
              <p className="content-placeholder">
                {CONTENT_SECTIONS.find((s) => s.id === section)?.label} -- coming soon.
              </p>
            )
          ) : (
            <p>
              {mode === 'local'
                ? 'Pair with a bridge to see what it knows.'
                : 'Connect via Hue Cloud to see what it knows.'}
            </p>
          )}
        </ErrorBoundary>
      </section>

      <BridgeOverlay
        open={bridgeOverlayOpen}
        onClose={() => setBridgeOverlayOpen(false)}
        mode={mode}
        onSelectMode={selectMode}
        config={config}
        connectionStatus={bridgeConnectionStatus}
        onPaired={setConfig}
        onForget={forget}
        bridgeConfigData={data?.config}
        onRefresh={refetch}
        refreshDisabled={!source || loading}
        refreshing={loading}
      />

      <PowerOverlay
        open={powerOverlayOpen}
        onClose={() => setPowerOverlayOpen(false)}
        lights={data?.lights as Record<string, unknown> | undefined}
        bridgeModelId={bridgeModelId}
      />

      <LightSensitivityNoticeOverlay
        open={lightSensitivityNoticeOpen}
        onDismiss={() => {
          dismissLightSensitivityNotice()
          setLightSensitivityNoticeOpen(false)
        }}
      />

      <TelegramBotErrorNotice />

      <BridgeChangesOverlay
        bridgeId={currentBridgeId}
        summary={bridgeChangesSummary}
        onClose={() => setBridgeChangesSummary(null)}
      />

      <HelpModeOverlay active={helpModeActive} onClose={() => setHelpModeActive(false)} />
    </div>
  )
}

export default App
