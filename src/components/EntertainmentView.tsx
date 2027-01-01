import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import {
  deleteStopBehavior,
  getEntertainmentStreamStatus,
  getStopBehavior,
  isDesktopAudioSyncRunning,
  pauseEntertainmentStream,
  resumeEntertainmentStream,
  setStopBehavior,
  startDesktopAudioSync,
  startEntertainmentStream as startLiveStream,
  stopDesktopAudioSync,
  stopEntertainmentStream as stopLiveStream,
  type StopBehavior,
} from '../api/hueEntertainmentStream'
import { deleteLightDesigns } from '../api/hueLightDesigns'
import { useBridgeResource } from '../hooks/useBridgeResource'
import {
  createBridgeEntertainmentConfiguration,
  deleteBridgeEntertainmentConfiguration,
  getBridgeEntertainmentConfigurations,
  getBridgeResourceId,
  getBridgeScenes,
  setBridgeEntertainmentStreaming,
  updateBridgeEntertainmentConfiguration,
  type BridgeEntertainmentConfiguration,
  type BridgeGroup,
  type BridgeSource,
} from '../lib/bridgeSource'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'
import {
  deriveDefaultPosition,
  fetchLightPlacementData,
  getChannelLightTargets,
  MAX_ENTERTAINMENT_LIGHTS,
  resolvePositions,
  resolveRoomDimensionsM,
  type LightPlacementData,
  type MemberOption,
} from '../lib/entertainmentPlacement'
import { musicSyncEngine } from '../lib/musicSyncEngine'
import { drawFrequencyBars } from '../lib/musicVisualizerCanvas'
import { loadMusicSyncPreference, loadRestGradientLightIds, saveRestGradientLightIds } from '../lib/storage'
import { listKnownBridges } from '../api/hueRemote'
import { PowerSwitch } from './PowerSwitch'
import { ResourceIdButton } from './ResourceIdButton'

interface EntertainmentViewProps {
  source: BridgeSource
  onRequestOverviewPositioning: (input: { bridgeRoomId: string | null; deviceId: string }) => void
  onRequestApiSandbox: (input: { resource: string; id?: string }) => void
  onRequestHuephoria: (configId: string) => void
}

function resolveBridgeRoomId(deviceId: string, rooms: BridgeGroup[]): string | null {
  return rooms.find((r) => (r.children ?? []).some((c) => c.rid === deviceId))?.id ?? null
}

const CONFIGURATION_TYPES = ['screen', 'monitor', 'music', '3dspace', 'other'] as const
const CONFIGURATION_TYPE_LABELS: Record<(typeof CONFIGURATION_TYPES)[number], string> = {
  screen: 'Screen',
  monitor: 'Monitor',
  music: 'Music',
  '3dspace': '3D space',
  other: 'Other',
}

const STOP_BEHAVIOR_OPTIONS: { kind: Exclude<StopBehavior['kind'], 'scene'>; label: string; hint: string }[] = [
  { kind: 'none', label: 'Leave as-is', hint: 'Lights stay exactly as they were' },
  { kind: 'off', label: 'Off', hint: 'Turn the lights off' },
  { kind: 'bright', label: 'Bright', hint: 'Warm white, full brightness' },
  { kind: 'dimmed', label: 'Dimmed', hint: 'Warm white, lower brightness' },
  { kind: 'nightlight', label: 'Night light', hint: 'Very low, warm brightness' },
  { kind: 'last-powerup', label: 'Last power-on status', hint: "Replay each light's own configured Power-on behavior" },
]

const PURPOSE_CONFIGURATION_TYPE: Record<'browserApi' | 'other', (typeof CONFIGURATION_TYPES)[number]> = {
  browserApi: 'music',
  other: 'other',
}

export function EntertainmentView({
  source,
  onRequestOverviewPositioning,
  onRequestApiSandbox,
  onRequestHuephoria,
}: EntertainmentViewProps) {
  const { data, error, loading, refetch } = useBridgeResource(source, getBridgeEntertainmentConfigurations)
  const { data: placementData } = useBridgeResource(source, fetchLightPlacementData)
  const [hasClientKey, setHasClientKey] = useState(false)
  useEffect(() => {
    if (source.kind !== 'local') return
    let cancelled = false
    void listKnownBridges()
      .then((bridges) => {
        if (!cancelled) setHasClientKey(bridges.some((b) => b.ip === source.bridgeIp && b.hasClientKey))
      })
      .catch(() => {
        if (!cancelled) setHasClientKey(false)
      })
    return () => {
      cancelled = true
    }
  }, [source])
  const canLiveStream = source.kind === 'local' && hasClientKey
  const [tab, setTab] = useState<'areas' | 'form'>('areas')
  const [editingConfig, setEditingConfig] = useState<BridgeEntertainmentConfiguration | null>(null)
  const [deletingConfig, setDeletingConfig] = useState<BridgeEntertainmentConfiguration | null>(null)

  const handleAddArea = () => {
    setEditingConfig(null)
    setTab('form')
  }

  const handleEditArea = (config: BridgeEntertainmentConfiguration) => {
    setEditingConfig(config)
    setTab('form')
  }

  const handleCloseForm = () => {
    setTab('areas')
    setEditingConfig(null)
  }

  const handleConfirmDelete = async () => {
    if (!deletingConfig) return
    const wasEditing = editingConfig?.id === deletingConfig.id
    if (musicSyncEngine.getState().activeConfigId === deletingConfig.id) musicSyncEngine.stop()
    await stopLiveStream(deletingConfig.id).catch(() => {})
    await deleteBridgeEntertainmentConfiguration(source, deletingConfig.id)
    await Promise.all([deleteLightDesigns(deletingConfig.id), deleteStopBehavior(deletingConfig.id)]).catch(() => {})
    refetch()
    if (wasEditing) handleCloseForm()
  }

  return (
    <div>
      <div className="box-tabs">
        <button type="button" className={tab === 'areas' ? 'active' : undefined} onClick={handleCloseForm}>
          Areas
        </button>
        <button
          type="button"
          className={tab === 'form' ? 'active' : undefined}
          onClick={() => {
            if (tab !== 'form') handleAddArea()
          }}
        >
          {editingConfig ? `Editing: ${editingConfig.metadata?.name ?? editingConfig.id}` : 'Add Area'}
        </button>
      </div>

      <div className="content-box">
        {tab === 'form' ? (
          editingConfig ? (
            <EntertainmentEditForm
              config={editingConfig}
              source={source}
              canLiveStream={canLiveStream}
              onClose={handleCloseForm}
              onChanged={refetch}
              onRequestOverviewPositioning={onRequestOverviewPositioning}
              onRequestDelete={() => setDeletingConfig(editingConfig)}
            />
          ) : (
            <SyncSetupWizard
              source={source}
              onClose={handleCloseForm}
              onCreated={refetch}
              onRequestOverviewPositioning={onRequestOverviewPositioning}
            />
          )
        ) : (
          <>
            {loading && !data && <p role="status">Loading entertainment areas…</p>}

            {error && (
              <div role="alert">
                <p>Failed to load entertainment areas: {error.message}</p>
                <button type="button" onClick={refetch}>
                  Retry
                </button>
              </div>
            )}

            {data && (
              <div className="entry-list">
                {data.map((config) => (
                  <EntertainmentEntryRow
                    key={config.id}
                    config={config}
                    source={source}
                    canLiveStream={canLiveStream}
                    entertainmentServiceIdByLightId={placementData?.entertainmentServiceIdByLightId}
                    onChanged={refetch}
                    onOpenInDesigner={onRequestHuephoria}
                    onRequestApiSandbox={onRequestApiSandbox}
                    onEdit={() => handleEditArea(config)}
                    onRequestDelete={() => setDeletingConfig(config)}
                  />
                ))}
                {data.length === 0 && <p className="entry-notice entry-notice-neutral">No entertainment areas found on this bridge.</p>}
              </div>
            )}
          </>
        )}
      </div>

      <ConfirmDeleteEntertainmentDialog
        open={deletingConfig !== null}
        name={deletingConfig ? (deletingConfig.metadata?.name ?? `Entertainment area ${deletingConfig.id}`) : ''}
        onCancel={() => setDeletingConfig(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  )
}

function EntertainmentEntryRow({
  config,
  source,
  canLiveStream,
  entertainmentServiceIdByLightId,
  onChanged,
  onOpenInDesigner,
  onRequestApiSandbox,
  onEdit,
  onRequestDelete,
}: {
  config: BridgeEntertainmentConfiguration
  source: BridgeSource
  canLiveStream: boolean
  entertainmentServiceIdByLightId: Map<string, string> | undefined
  onChanged: () => void
  onOpenInDesigner: (configId: string) => void
  onRequestApiSandbox: EntertainmentViewProps['onRequestApiSandbox']
  onEdit: () => void
  onRequestDelete: () => void
}) {
  const name = config.metadata?.name ?? `Entertainment area ${config.id}`
  const [syncState, setSyncState] = useState(() => musicSyncEngine.getState())
  useEffect(() => musicSyncEngine.subscribe(setSyncState), [])
  const isSyncing = syncState.activeConfigId === config.id && syncState.capturing

  useEffect(() => {
    if (syncState.activeConfigId === config.id && syncState.error && !syncState.driveLights) onChanged()
  }, [config.id, syncState.activeConfigId, syncState.error, syncState.driveLights, onChanged])
  const handoverCount = syncState.releaseHandover?.configId === config.id ? syncState.releaseHandover.count : null
  const prevHandoverCountRef = useRef(handoverCount)
  useEffect(() => {
    const prev = prevHandoverCountRef.current
    prevHandoverCountRef.current = handoverCount
    if (handoverCount !== null && handoverCount !== prev) onChanged()
  }, [handoverCount, onChanged])
  const capturingElsewhere = syncState.capturing && syncState.activeConfigId !== config.id

  const [sessionMismatch, setSessionMismatch] = useState(false)
  useEffect(() => {
    if (!canLiveStream || config.status !== 'active') {
      // oxlint-disable-next-line react/set-state-in-effect -- reacting to config.status/canLiveStream (props), not looping on its own state
      setSessionMismatch(false)
      return
    }
    let cancelled = false
    void getEntertainmentStreamStatus(config.id).then((streaming) => {
      if (!cancelled) setSessionMismatch(!streaming)
    })
    return () => {
      cancelled = true
    }
  }, [config.id, config.status, canLiveStream])
  const isCustomDesignArea = config.configuration_type === 'music'
  const previewCanvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = previewCanvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    if (!isSyncing) {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      return
    }
    return musicSyncEngine.onFrame((data, nyquist) => drawFrequencyBars(ctx, data, nyquist, canvas.width, canvas.height))
  }, [isSyncing])

  const resumePreference = !syncState.capturing ? loadMusicSyncPreference() : null
  const canResume = resumePreference?.configId === config.id

  const handleCapture = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    if (isSyncing) {
      void musicSyncEngine.stop()
      return
    }
    musicSyncEngine.setSource(source)
    musicSyncEngine.setTarget(config.id, getChannelLightTargets(config, entertainmentServiceIdByLightId))
    void musicSyncEngine.start()
  }

  const handleChangeCapture = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    if (isSyncing) musicSyncEngine.stop()
    musicSyncEngine.setSource(source)
    musicSyncEngine.setTarget(config.id, getChannelLightTargets(config, entertainmentServiceIdByLightId))
    void musicSyncEngine.start()
  }

  const [desktopAudioRunning, setDesktopAudioRunning] = useState(false)
  useEffect(() => {
    let cancelled = false
    void isDesktopAudioSyncRunning(config.id).then((running) => {
      if (!cancelled) setDesktopAudioRunning(running)
    })
    return () => {
      cancelled = true
    }
  }, [config.id])

  const handleToggleDesktopAudio = async (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    if (desktopAudioRunning) {
      await stopDesktopAudioSync(config.id)
      setDesktopAudioRunning(false)
    } else {
      const channelIds = getChannelLightTargets(config, entertainmentServiceIdByLightId).map((t) => t.channelId)
      await startDesktopAudioSync(config.id, channelIds)
      setDesktopAudioRunning(true)
    }
  }

  const handleToggleStreaming = async (nextOn: boolean) => {
    if (!nextOn && isSyncing) musicSyncEngine.setDriveLights(false)
    try {
      await setBridgeEntertainmentStreaming(source, config.id, nextOn ? 'start' : 'stop')
    } catch (err) {
      if (!nextOn && isSyncing) musicSyncEngine.setDriveLights(syncState.driveLights)
      throw err
    }
    if (nextOn && canLiveStream && source.kind === 'local') {
      const lightIds = [
        ...new Set(getChannelLightTargets(config, entertainmentServiceIdByLightId).flatMap((t) => t.lightIds)),
      ]
      const generation = await startLiveStream(source.bridgeIp, config.id, lightIds)
      if (isSyncing) {
        musicSyncEngine.setStreamGeneration(config.id, generation)
        musicSyncEngine.setDriveLights(true)
      }
    } else if (!nextOn) {
      await stopLiveStream(config.id)
      if (desktopAudioRunning) {
        await stopDesktopAudioSync(config.id)
        setDesktopAudioRunning(false)
      }
    }
    onChanged()
  }

  return (
    <div
      className="entry-item selectable"
      role="button"
      tabIndex={0}
      onClick={onEdit}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onEdit()
        }
      }}
    >
      <div className="entertainment-row-main">
        <PowerSwitch on={config.status === 'active'} onToggle={handleToggleStreaming} />
        <div className="entry-label entertainment-row-name">
          {name}
          {config.configuration_type && (
            <span className="entry-label-type"> ({CONFIGURATION_TYPE_LABELS[config.configuration_type]})</span>
          )}
        </div>
        {isCustomDesignArea && (
          <div className="entertainment-row-viz-group">
            {isSyncing && syncState.previewImage && (
              <img
                src={syncState.previewImage}
                alt=""
                title={syncState.sourceLabel ?? undefined}
                className="entertainment-row-tab-preview"
              />
            )}
            <button
              type="button"
              className="entertainment-row-capture-button"
              onClick={handleCapture}
              disabled={capturingElsewhere}
              aria-label={isSyncing ? 'Stop capture' : 'Start capture'}
            >
              <canvas ref={previewCanvasRef} width={220} height={90} className="entertainment-row-visualizer" />
            </button>
          </div>
        )}
        <div className="entertainment-row-meta">
          <span className="entertainment-streaming-badge">
            <span className={`bridge-status-dot${config.status === 'active' ? ' connected' : ' error'}`} aria-hidden="true" />
            {config.status === 'active' ? 'Streaming' : 'Not streaming'}
          </span>
          <ResourceIdButton resource="entertainment_configuration" id={config.id} onRequestApiSandbox={onRequestApiSandbox} />
        </div>
        <div className="entertainment-row-actions">
          {isCustomDesignArea && (
            <button type="button" onClick={handleChangeCapture} disabled={capturingElsewhere}>
              {isSyncing ? 'Change capture' : canResume ? 'Resume capture' : 'Capture'}
            </button>
          )}
          {isCustomDesignArea && canLiveStream && (
            <button
              type="button"
              onClick={(e) => void handleToggleDesktopAudio(e)}
              disabled={config.status !== 'active'}
              title={
                config.status !== 'active'
                  ? 'Turn on Streaming first'
                  : 'Linux only -- captures this computer\'s own speaker output via cava, no browser tab needed'
              }
            >
              {desktopAudioRunning ? 'Stop desktop audio' : 'Desktop audio'}
            </button>
          )}
          {isCustomDesignArea && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onOpenInDesigner(config.id)
              }}
            >
              Huephoria
            </button>
          )}
          <button
            type="button"
            className="button-danger entry-row-remove"
            onClick={(e) => {
              e.stopPropagation()
              onRequestDelete()
            }}
          >
            Remove
          </button>
        </div>
      </div>
      {!canLiveStream && (
        <p className="field-hint">
          {source.kind === 'local'
            ? 'No clientkey on this pairing yet -- re-pair with the bridge to stream.'
            : "Remote mode can't stream -- switch to Local mode."}
        </p>
      )}
      {sessionMismatch && (
        <p role="alert" className="entry-notice">
          The bridge reports this area as streaming, but HeyHue's own backend has no open session
          for it -- likely orphaned by a backend restart. If nothing else (the official app, Hue
          Sync, another device) is genuinely streaming this area right now,{' '}
          <button
            type="button"
            className="link-button"
            onClick={async (e) => {
              e.stopPropagation()
              await setBridgeEntertainmentStreaming(source, config.id, 'stop')
              setSessionMismatch(false)
              onChanged()
            }}
          >
            turn it off
          </button>
          .
        </p>
      )}
    </div>
  )
}

function EntertainmentEditForm({
  config,
  source,
  canLiveStream,
  onClose,
  onChanged,
  onRequestOverviewPositioning,
  onRequestDelete,
}: {
  config: BridgeEntertainmentConfiguration
  source: BridgeSource
  canLiveStream: boolean
  onClose: () => void
  onChanged: () => void
  onRequestOverviewPositioning: EntertainmentViewProps['onRequestOverviewPositioning']
  onRequestDelete: () => void
}) {
  const initialName = config.metadata?.name ?? `Entertainment area ${config.id}`
  const [name, setName] = useState(initialName)
  const [configurationType, setConfigurationType] = useState<(typeof CONFIGURATION_TYPES)[number]>(
    config.configuration_type ?? 'other',
  )
  const [selectedLightIds, setSelectedLightIds] = useState<string[]>(
    () => config.light_services?.map((s) => s.rid) ?? [],
  )
  const [positions, setPositions] = useState<Record<string, { x: number; y: number; z: number }>>({})
  const [splitLightIds, setSplitLightIds] = useState<Set<string>>(new Set())
  const [restGradientLightIds, setRestGradientLightIds] = useState<Set<string>>(
    () => new Set(loadRestGradientLightIds(config.id)),
  )
  const savedSnapshotRef = useRef<{
    name: string
    configurationType: (typeof CONFIGURATION_TYPES)[number]
    selectedLightIds: string[]
    positions: Record<string, { x: number; y: number; z: number }>
    splitLightIds: Set<string>
  } | null>(null)
  const [autosaving, setAutosaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [liveStreaming, setLiveStreaming] = useState(false)

  const [streamProxyMode, setStreamProxyMode] = useState<'auto' | 'manual'>(config.stream_proxy?.mode ?? 'auto')
  const [streamProxyNodeRid, setStreamProxyNodeRid] = useState<string | undefined>(config.stream_proxy?.node?.rid)
  const [streamProxySaving, setStreamProxySaving] = useState(false)
  const [streamProxyError, setStreamProxyError] = useState<string | null>(null)
  const [bridgeResourceId, setBridgeResourceId] = useState<string | null>(null)
  useEffect(() => {
    void getBridgeResourceId(source).then((id) => {
      // oxlint-disable-next-line react/set-state-in-effect
      setBridgeResourceId(id)
    })
  }, [source])
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- resyncing when `onChanged` refetches this config (e.g. after this dialog's own save) or a different area is opened
    setStreamProxyMode(config.stream_proxy?.mode ?? 'auto')
    // oxlint-disable-next-line react/set-state-in-effect
    setStreamProxyNodeRid(config.stream_proxy?.node?.rid)
  }, [config.stream_proxy?.mode, config.stream_proxy?.node?.rid])

  const saveStreamProxy = async (next: { mode: 'auto' | 'manual'; node?: { rid: string; rtype: string } }) => {
    setStreamProxySaving(true)
    setStreamProxyError(null)
    try {
      await updateBridgeEntertainmentConfiguration(source, config.id, { streamProxy: next })
      onChanged()
    } catch (err) {
      setStreamProxyError(err instanceof Error ? err.message : 'Failed to save')
    } finally {
      setStreamProxySaving(false)
    }
  }
  const pickStreamProxyAuto = (auto: boolean) => {
    setStreamProxyMode(auto ? 'auto' : 'manual')
    if (auto) void saveStreamProxy({ mode: 'auto' })
  }
  const pickStreamProxyNode = (node: { rid: string; rtype: string }) => {
    setStreamProxyNodeRid(node.rid)
    void saveStreamProxy({ mode: 'manual', node })
  }

  const [stopBehavior, setStopBehaviorState] = useState<StopBehavior>({ kind: 'none' })
  const [stopBehaviorSaving, setStopBehaviorSaving] = useState(false)
  const [stopBehaviorError, setStopBehaviorError] = useState<string | null>(null)
  const { data: stopBehaviorScenes } = useBridgeResource(source, getBridgeScenes)
  useEffect(() => {
    let cancelled = false
    void getStopBehavior(config.id).then((behavior) => {
      // oxlint-disable-next-line react/set-state-in-effect -- one-time load of this area's saved stop-behavior preference
      if (!cancelled) setStopBehaviorState(behavior ?? { kind: 'none' })
    })
    return () => {
      cancelled = true
    }
  }, [config.id])
  const pickStopBehavior = (next: StopBehavior) => {
    setStopBehaviorState(next)
    setStopBehaviorSaving(true)
    setStopBehaviorError(null)
    void setStopBehavior(config.id, next)
      .catch((err) => setStopBehaviorError(err instanceof Error ? err.message : 'Failed to save'))
      .finally(() => setStopBehaviorSaving(false))
  }

  useEffect(() => {
    if (!canLiveStream) return
    if (config.status !== 'active') {
      // oxlint-disable-next-line react/set-state-in-effect -- reacting to config.status (a prop), not looping on its own state
      setLiveStreaming(false)
      return
    }
    let cancelled = false
    void getEntertainmentStreamStatus(config.id).then((streaming) => {
      // oxlint-disable-next-line react/set-state-in-effect -- resyncing this dialog's own "is our DTLS session still open" state against the backend, since a remount can't otherwise know
      if (!cancelled) setLiveStreaming(streaming)
    })
    return () => {
      cancelled = true
    }
  }, [config.id, config.status, canLiveStream])

  const pauseChainRef = useRef(Promise.resolve())
  useEffect(() => {
    pauseChainRef.current = pauseChainRef.current.then(() =>
      pauseEntertainmentStream(config.id).catch(() => {}),
    )
    return () => {
      pauseChainRef.current = pauseChainRef.current.then(() =>
        resumeEntertainmentStream(config.id).catch(() => {}),
      )
    }
  }, [config.id])

  const {
    data: placementData,
    error: placementError,
    refetch: refetchPlacementData,
  } = useBridgeResource(source, fetchLightPlacementData)

  useEffect(() => {
    if (!placementData) return
    const lightIdByServiceId = new Map(
      Array.from(placementData.entertainmentServiceIdByLightId.entries()).map(([lightId, serviceId]) => [
        serviceId,
        lightId,
      ]),
    )
    const initial: Record<string, { x: number; y: number; z: number }> = {}
    const initialSplit = new Set<string>()
    for (const loc of config.locations?.service_locations ?? []) {
      const lightId = lightIdByServiceId.get(loc.service.rid)
      if (!lightId) continue
      const p = loc.positions?.[0]
      initial[lightId] = p ? { x: p.x, y: p.y, z: p.z } : { x: 0, y: 1, z: 0 }
      if ((loc.positions?.length ?? 0) >= 2) initialSplit.add(lightId)
    }
    // oxlint-disable-next-line react/set-state-in-effect -- one-time hydration once placementData (needed to reverse-map entertainment-service ids back to light ids) finishes loading
    setPositions(initial)
    // oxlint-disable-next-line react/set-state-in-effect -- same one-time hydration as setPositions above
    setSplitLightIds(initialSplit)
    savedSnapshotRef.current = {
      name: initialName,
      configurationType: config.configuration_type ?? 'other',
      selectedLightIds: config.light_services?.map((s) => s.rid) ?? [],
      positions: initial,
      splitLightIds: initialSplit,
    }
  }, [placementData, config, initialName])

  const autosaveChainRef = useRef(Promise.resolve())
  const pendingSaveRef = useRef<(() => void) | null>(null)
  useEffect(() => () => pendingSaveRef.current?.(), [])

  useEffect(() => {
    pendingSaveRef.current = null
    if (!placementData) return
    const saved = savedSnapshotRef.current
    if (!saved) return
    const trimmed = name.trim()
    if (!trimmed || selectedLightIds.length > MAX_ENTERTAINMENT_LIGHTS) return
    const membershipChanged = !membershipUnchanged(
      selectedLightIds,
      positions,
      splitLightIds,
      saved.selectedLightIds,
      saved.positions,
      saved.splitLightIds,
    )
    if (trimmed === saved.name && configurationType === saved.configurationType && !membershipChanged) return

    const save = () => {
      pendingSaveRef.current = null
      autosaveChainRef.current = autosaveChainRef.current.then(async () => {
        setAutosaving(true)
        setError(null)
        if (liveStreaming) await pauseEntertainmentStream(config.id)
        try {
          await updateBridgeEntertainmentConfiguration(source, config.id, {
            name: trimmed,
            configurationType,
            ...(membershipChanged && {
              positions: selectedLightIds
                .map((lightId) => {
                  const entertainmentServiceId = placementData.entertainmentServiceIdByLightId.get(lightId)
                  return entertainmentServiceId
                    ? {
                        entertainmentServiceId,
                        positions: resolvePositions(positions[lightId] ?? { x: 0, y: 1, z: 0 }, splitLightIds.has(lightId)),
                      }
                    : null
                })
                .filter((p): p is NonNullable<typeof p> => p !== null),
            }),
          })
          if (membershipChanged) {
            if (liveStreaming) await stopLiveStream(config.id)
            setLiveStreaming(false)
          }
          savedSnapshotRef.current = { name: trimmed, configurationType, selectedLightIds, positions, splitLightIds }
          onChanged()
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to save')
        } finally {
          setAutosaving(false)
          if (liveStreaming && !membershipChanged) await resumeEntertainmentStream(config.id)
        }
      })
    }
    pendingSaveRef.current = save
    const handle = setTimeout(save, 700)
    return () => clearTimeout(handle)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onChanged (the parent's refetch) is only called inside the debounced callback, not used to decide whether to (re)schedule it; including it would reset the debounce timer on every unrelated parent render
  }, [name, configurationType, selectedLightIds, positions, splitLightIds, placementData, liveStreaming, source, config.id])

  const toggleLight = (lightId: string) => {
    setSelectedLightIds((prev) => (prev.includes(lightId) ? prev.filter((id) => id !== lightId) : [...prev, lightId]))
    if (placementData && !(lightId in positions)) {
      const deviceId = placementData.deviceIdByLightId.get(lightId)
      const roomDimensionsM = deviceId ? resolveRoomDimensionsM(deviceId, placementData.rooms, placementData.heyHueRooms) : undefined
      setPositions((prev) => ({
        ...prev,
        [lightId]: deviceId ? deriveDefaultPosition(deviceId, placementData.devicePositions, roomDimensionsM) : { x: 0, y: 1, z: 0 },
      }))
    }
  }

  const setSegmentMode = (lightId: string, mode: SegmentMode) => {
    setSplitLightIds((prev) => {
      const next = new Set(prev)
      if (mode === 'streaming') next.add(lightId)
      else next.delete(lightId)
      return next
    })
    setRestGradientLightIds((prev) => {
      const next = new Set(prev)
      if (mode === 'rest') next.add(lightId)
      else next.delete(lightId)
      saveRestGradientLightIds(config.id, [...next])
      return next
    })
  }

  const handleRequestPositioning = (lightId: string) => {
    if (!placementData) return
    const deviceId = placementData.deviceIdByLightId.get(lightId)
    if (!deviceId) return
    onClose()
    onRequestOverviewPositioning({ bridgeRoomId: resolveBridgeRoomId(deviceId, placementData.rooms), deviceId })
  }

  return (
    <div className="entertainment-area-form">
      <label className="field">
        <span>Name</span>
        <input type="text" name="edit-entertainment-name" value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
      </label>

      <label className="field">
        <span>Type</span>
        <select
          name="edit-entertainment-config-type"
          value={configurationType}
          onChange={(e) => setConfigurationType(e.target.value as (typeof CONFIGURATION_TYPES)[number])}
        >
          {CONFIGURATION_TYPES.map((t) => (
            <option key={t} value={t}>
              {CONFIGURATION_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </label>

      <fieldset className="field">
        <legend>Connected lamps</legend>
        {placementError && (
          <p role="alert" className="entry-notice">
            Failed to load lights: {placementError.message}{' '}
            <button type="button" onClick={() => refetchPlacementData()}>
              Retry
            </button>
          </p>
        )}
        {placementData && (
          <>
            {hasAnyUnpositioned(placementData.lights, placementData) && (
              <p className="field-hint">
                A ⚠️ means that light still needs positioning -- click it to go place it on
                Overview's own canvas (you'll leave this form, since you'll be switching tabs).
              </p>
            )}
            <LightPositionPicker
              options={placementData.lights}
              placementData={placementData}
              selectedLightIds={selectedLightIds}
              splitLightIds={splitLightIds}
              restGradientLightIds={restGradientLightIds}
              onToggle={toggleLight}
              onSetSegmentMode={setSegmentMode}
              onRequestPositioning={handleRequestPositioning}
            />
          </>
        )}
      </fieldset>

      <fieldset className="field">
        <legend>Performance</legend>
        <p className="field-hint">
          If you have problems during synchronization, try a different device to serve as the hub
          for sync information. Pick a centrally located light in this area, or the bridge itself if
          it's near your lights.
        </p>
        <label className="checkbox-row">
          <PowerSwitch on={streamProxyMode === 'auto'} onToggle={async (next) => pickStreamProxyAuto(next)} />
          Automatic selection
        </label>
        {streamProxyMode === 'manual' && (
          <div className="light-config-list">
            {bridgeResourceId && (
              <label className="checkbox-row">
                <input
                  type="radio"
                  name="stream-proxy-node"
                  checked={streamProxyNodeRid === bridgeResourceId}
                  onChange={() => pickStreamProxyNode({ rid: bridgeResourceId, rtype: 'entertainment' })}
                />
                <span>
                  <strong>Bridge</strong>
                </span>
              </label>
            )}
            {placementData?.lights
              .filter((light) => selectedLightIds.includes(light.id))
              .map((light) => {
                const entertainmentServiceId = placementData.entertainmentServiceIdByLightId.get(light.id)
                if (!entertainmentServiceId) return null
                return (
                  <label key={light.id} className="checkbox-row">
                    <input
                      type="radio"
                      name="stream-proxy-node"
                      checked={streamProxyNodeRid === entertainmentServiceId}
                      onChange={() => pickStreamProxyNode({ rid: entertainmentServiceId, rtype: 'entertainment' })}
                    />
                    <span>
                      <strong>{light.name}</strong>
                    </span>
                  </label>
                )
              })}
          </div>
        )}
        {streamProxySaving && <p className="field-hint">Saving…</p>}
        {streamProxyError && (
          <p role="alert" className="entry-notice">
            {streamProxyError}
          </p>
        )}
      </fieldset>

      <fieldset className="field">
        <legend>When sync stops</legend>
        <p className="field-hint">What should this area's lights do once synchronization ends?</p>
        <div className="light-config-list">
          {STOP_BEHAVIOR_OPTIONS.map((o) => (
            <label key={o.kind} className="checkbox-row">
              <input
                type="radio"
                name="stop-behavior"
                checked={stopBehavior.kind === o.kind}
                onChange={() => pickStopBehavior({ kind: o.kind })}
              />
              <span>
                <strong>{o.label}</strong>
                <span className="field-hint light-config-option-hint">{o.hint}</span>
              </span>
            </label>
          ))}
          <label className="checkbox-row">
            <input
              type="radio"
              name="stop-behavior"
              checked={stopBehavior.kind === 'scene'}
              onChange={() => {
                const sceneId = stopBehaviorScenes?.[0]?.id
                if (sceneId) pickStopBehavior({ kind: 'scene', sceneId })
              }}
            />
            <span>
              <strong>Recall a scene</strong>
              <span className="field-hint light-config-option-hint">Any scene on the bridge, not just this area's own lights</span>
            </span>
          </label>
        </div>
        {stopBehavior.kind === 'scene' && (
          <label className="field">
            <span>Scene</span>
            <select
              name="stop-behavior-scene"
              value={stopBehavior.sceneId}
              onChange={(e) => pickStopBehavior({ kind: 'scene', sceneId: e.target.value })}
            >
              {(stopBehaviorScenes ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.metadata?.name ?? s.id}
                </option>
              ))}
            </select>
          </label>
        )}
        {stopBehaviorSaving && <p className="field-hint">Saving…</p>}
        {stopBehaviorError && (
          <p role="alert" className="entry-notice">
            {stopBehaviorError}
          </p>
        )}
      </fieldset>

      {autosaving && <p className="field-hint">Saving…</p>}
      {error && (
        <p role="alert" className="field">
          {error}
        </p>
      )}

      <div className="dialog-actions">
        <button type="button" className="button-danger" onClick={onRequestDelete}>
          Delete
        </button>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  )
}

function ConfirmDeleteEntertainmentDialog({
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
      // oxlint-disable-next-line react/set-state-in-effect -- resetting for a fresh item each time this opens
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
      setError(err instanceof Error ? err.message : 'Failed to delete')
      setSubmitting(false)
    }
  }

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <h3>Delete entertainment area?</h3>
      <p className="field-hint">Delete "{name}" from the bridge? This cannot be undone.</p>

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

function hasKnownPosition(lightId: string, data: LightPlacementData): boolean {
  const deviceId = data.deviceIdByLightId.get(lightId)
  return Boolean(deviceId && data.devicePositions.has(deviceId))
}

function hasAnyUnpositioned(options: MemberOption[], data: LightPlacementData): boolean {
  return options.some((light) => !hasKnownPosition(light.id, data))
}

function membershipUnchanged(
  selectedLightIds: string[],
  positions: Record<string, { x: number; y: number; z: number }>,
  splitLightIds: Set<string>,
  initialSelectedLightIds: string[],
  initialPositions: Record<string, { x: number; y: number; z: number }> | null,
  initialSplitLightIds: Set<string>,
): boolean {
  if (!initialPositions) return false
  if (selectedLightIds.length !== initialSelectedLightIds.length) return false
  const initialSet = new Set(initialSelectedLightIds)
  return selectedLightIds.every((id) => {
    if (!initialSet.has(id)) return false
    const a = positions[id]
    const b = initialPositions[id]
    if (!(a && b && a.x === b.x && a.y === b.y && a.z === b.z)) return false
    return splitLightIds.has(id) === initialSplitLightIds.has(id)
  })
}

type SegmentMode = 'none' | 'streaming' | 'rest'

function LightPositionPicker({
  options,
  placementData,
  selectedLightIds,
  splitLightIds,
  restGradientLightIds,
  onToggle,
  onSetSegmentMode,
  onRequestPositioning,
}: {
  options: MemberOption[]
  placementData: LightPlacementData
  selectedLightIds: string[]
  splitLightIds: Set<string>
  restGradientLightIds?: Set<string>
  onToggle: (lightId: string) => void
  onSetSegmentMode: (lightId: string, mode: SegmentMode) => void
  onRequestPositioning: (lightId: string) => void
}) {
  const [expandedRoomIds, setExpandedRoomIds] = useState<Set<string>>(new Set())
  if (options.length === 0) return <p>No lights available.</p>

  const atCap = selectedLightIds.length >= MAX_ENTERTAINMENT_LIGHTS

  const roomIdByLightId = new Map<string, string>()
  for (const light of options) {
    const deviceId = placementData.deviceIdByLightId.get(light.id)
    const room = deviceId ? placementData.rooms.find((r) => r.children?.some((c) => c.rtype === 'device' && c.rid === deviceId)) : undefined
    if (room) roomIdByLightId.set(light.id, room.id)
  }
  const lightsByRoomId = new Map<string, MemberOption[]>()
  const ungrouped: MemberOption[] = []
  for (const light of options) {
    const roomId = roomIdByLightId.get(light.id)
    if (!roomId) {
      ungrouped.push(light)
      continue
    }
    const bucket = lightsByRoomId.get(roomId)
    if (bucket) bucket.push(light)
    else lightsByRoomId.set(roomId, [light])
  }

  const toggleRoomExpanded = (roomId: string) => {
    setExpandedRoomIds((prev) => {
      const next = new Set(prev)
      if (next.has(roomId)) next.delete(roomId)
      else next.add(roomId)
      return next
    })
  }

  const toggleRoomLights = (roomLights: MemberOption[], checked: boolean) => {
    for (const light of roomLights) {
      const alreadyChecked = selectedLightIds.includes(light.id)
      if (checked !== alreadyChecked) onToggle(light.id)
    }
  }

  const renderLightRow = (light: MemberOption) => {
    const checked = selectedLightIds.includes(light.id)
    const positioned = hasKnownPosition(light.id, placementData)
    const segmentCount = placementData.entertainmentSegmentCountByLightId.get(light.id) ?? 1
    const mode: SegmentMode = splitLightIds.has(light.id) ? 'streaming' : restGradientLightIds?.has(light.id) ? 'rest' : 'none'
    return (
      <div key={light.id} className="entertainment-position-row">
        <label className="checkbox-row">
          <input
            type="checkbox"
            name={`entertainment-light-${light.id}`}
            checked={checked}
            disabled={atCap && !checked}
            onChange={() => onToggle(light.id)}
          />
          {light.name}
        </label>
        {checked && segmentCount > 1 && (restGradientLightIds ? (
          <div className="entertainment-position-segment-mode" role="radiogroup" aria-label={`${light.name} segmentation`}>
            {(
              [
                ['none', 'No segmentation'],
                ['streaming', 'Via Streaming API (2 zones)'],
                ['rest', 'Via REST gradient (up to 5 zones)'],
              ] as [SegmentMode, string][]
            ).map(([value, label]) => (
              <label key={value} className="checkbox-row entertainment-position-split">
                <input
                  type="radio"
                  name={`entertainment-light-segmode-${light.id}`}
                  checked={mode === value}
                  onChange={() => onSetSegmentMode(light.id, value)}
                />
                {label}
              </label>
            ))}
          </div>
        ) : (
          <label className="checkbox-row entertainment-position-split">
            <input
              type="checkbox"
              name={`entertainment-light-split-${light.id}`}
              checked={splitLightIds.has(light.id)}
              onChange={() => onSetSegmentMode(light.id, mode === 'streaming' ? 'none' : 'streaming')}
            />
            Split into 2 zones
          </label>
        ))}
        {!positioned && (
          <button
            type="button"
            className="icon-button entertainment-position-warning"
            title="needs positioning"
            aria-label={`${light.name} needs positioning`}
            onClick={() => onRequestPositioning(light.id)}
          >
            ⚠️
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="entertainment-position-list">
      <p className={selectedLightIds.length > MAX_ENTERTAINMENT_LIGHTS ? 'entry-notice' : 'field-hint'}>
        {selectedLightIds.length} / {MAX_ENTERTAINMENT_LIGHTS} lights -- that's the bridge's own hard cap per entertainment area,
        not a HeyHue limit.
        {selectedLightIds.length > MAX_ENTERTAINMENT_LIGHTS && ' Unselect some lights, otherwise this selection is not saved.'}
      </p>
      {placementData.rooms.map((room) => {
        const roomLights = lightsByRoomId.get(room.id)
        if (!roomLights || roomLights.length === 0) return null
        const expanded = expandedRoomIds.has(room.id)
        const selectedCount = roomLights.filter((l) => selectedLightIds.includes(l.id)).length
        const roomChecked = selectedCount === roomLights.length
        const roomPartiallyPicked = selectedCount > 0 && !roomChecked
        return (
          <div key={room.id} className="switch-target-room">
            <div className="switch-target-room-header">
              <button
                type="button"
                className="switch-target-room-chevron"
                aria-expanded={expanded}
                aria-label={expanded ? `Collapse ${room.metadata?.name ?? room.id}` : `Expand ${room.metadata?.name ?? room.id}`}
                onClick={() => toggleRoomExpanded(room.id)}
              >
                {expanded ? '▾' : '▸'}
              </button>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={roomChecked}
                  disabled={atCap && !roomChecked}
                  ref={(el) => {
                    if (el) el.indeterminate = roomPartiallyPicked
                  }}
                  onChange={(e) => toggleRoomLights(roomLights, e.target.checked)}
                />
                {room.metadata?.name ?? room.id}
              </label>
            </div>
            {expanded && <div className="switch-target-room-lights">{roomLights.map(renderLightRow)}</div>}
          </div>
        )
      })}
      {ungrouped.map(renderLightRow)}
    </div>
  )
}

function SyncSetupWizard({
  source,
  onClose,
  onCreated,
  onRequestOverviewPositioning,
}: {
  source: BridgeSource
  onClose: () => void
  onCreated: () => void
  onRequestOverviewPositioning: EntertainmentViewProps['onRequestOverviewPositioning']
}) {
  const [purpose, setPurpose] = useState<'browserApi' | 'other'>('browserApi')
  const [name, setName] = useState('')
  const [configurationType, setConfigurationType] = useState<(typeof CONFIGURATION_TYPES)[number]>('other')
  const [selectedLightIds, setSelectedLightIds] = useState<string[]>([])
  const [positions, setPositions] = useState<Record<string, { x: number; y: number; z: number }>>({})
  const [splitLightIds, setSplitLightIds] = useState<Set<string>>(new Set())
  const [restGradientLightIds, setRestGradientLightIds] = useState<Set<string>>(new Set())
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const { data: wizardData } = useBridgeResource(source, fetchLightPlacementData)

  const browserApiInitRef = useRef(false)
  useEffect(() => {
    if (browserApiInitRef.current || !wizardData) return
    browserApiInitRef.current = true
    const initialPositions: Record<string, { x: number; y: number; z: number }> = {}
    for (const light of wizardData.lights) {
      const deviceId = wizardData.deviceIdByLightId.get(light.id)
      const roomDimensionsM = deviceId ? resolveRoomDimensionsM(deviceId, wizardData.rooms, wizardData.heyHueRooms) : undefined
      initialPositions[light.id] = deviceId
        ? deriveDefaultPosition(deviceId, wizardData.devicePositions, roomDimensionsM)
        : { x: 0, y: 1, z: 0 }
    }
    setPositions(initialPositions)
    setSelectedLightIds([])
    setName('Browser Tab sync')
    setConfigurationType(PURPOSE_CONFIGURATION_TYPE.browserApi)
  }, [wizardData])

  const handlePurposeChange = (next: 'browserApi' | 'other') => {
    setPurpose(next)
    setName(next === 'browserApi' ? 'Browser Tab sync' : 'Streaming area')
    setConfigurationType(PURPOSE_CONFIGURATION_TYPE[next])
  }

  const toggleLight = (lightId: string) => {
    setSelectedLightIds((prev) => (prev.includes(lightId) ? prev.filter((id) => id !== lightId) : [...prev, lightId]))
  }

  const setSegmentMode = (lightId: string, mode: SegmentMode) => {
    setSplitLightIds((prev) => {
      const next = new Set(prev)
      if (mode === 'streaming') next.add(lightId)
      else next.delete(lightId)
      return next
    })
    setRestGradientLightIds((prev) => {
      const next = new Set(prev)
      if (mode === 'rest') next.add(lightId)
      else next.delete(lightId)
      return next
    })
  }

  const handleRequestPositioning = (lightId: string) => {
    if (!wizardData) return
    const deviceId = wizardData.deviceIdByLightId.get(lightId)
    if (!deviceId) return
    onClose()
    onRequestOverviewPositioning({ bridgeRoomId: resolveBridgeRoomId(deviceId, wizardData.rooms), deviceId })
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed || (purpose === 'browserApi' && selectedLightIds.length === 0) || !wizardData) return

    setSubmitting(true)
    setError(null)
    try {
      const newConfigId = await createBridgeEntertainmentConfiguration(source, {
        name: trimmed,
        configurationType,
        positions: selectedLightIds
          .map((lightId) => {
            const entertainmentServiceId = wizardData.entertainmentServiceIdByLightId.get(lightId)
            return entertainmentServiceId
              ? {
                  entertainmentServiceId,
                  positions: resolvePositions(positions[lightId] ?? { x: 0, y: 1, z: 0 }, splitLightIds.has(lightId)),
                }
              : null
          })
          .filter((p): p is NonNullable<typeof p> => p !== null),
      })
      if (restGradientLightIds.size > 0) saveRestGradientLightIds(newConfigId, [...restGradientLightIds])
      onCreated()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create the entertainment area')
      setSubmitting(false)
    }
  }

  return (
    <div className="entertainment-area-form">
      <form onSubmit={handleSubmit}>
        <h3>Set up an entertainment area</h3>

        <div className="tile-button-row">
          <button
            type="button"
            className={`tile-button${purpose === 'browserApi' ? ' active' : ''}`}
            onClick={() => handlePurposeChange('browserApi')}
          >
            🪟 Browser Tab sync
          </button>
          <button
            type="button"
            className={`tile-button${purpose === 'other' ? ' active' : ''}`}
            onClick={() => handlePurposeChange('other')}
          >
            Other
          </button>
        </div>

        {purpose === 'browserApi' && (
          <p className="field-hint">
            Captures another browser tab's audio -- works today. In the share picker, you can also
            choose "Entire Screen" and check "Share system audio" to capture everything your
            computer plays, not just a tab (Windows + Chrome/Edge only -- not available on macOS or
            Firefox).
          </p>
        )}
        {purpose === 'other' && (
          <p className="field-hint">
            Just a container -- a DTLS session and the lights bound to it, no real source behind
            it. Useful for a HeyHue-native scene's own Streaming API use, or to test something
            like Huephoria's Transient Wave without sharing a tab for no reason. Lights are
            optional here.
          </p>
        )}

        <label className="field">
          <span>Name</span>
          <input type="text" name="entertainment-wizard-name" value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
        </label>

        <label className="field">
          <span>Type</span>
          {purpose === 'browserApi' ? (
            <span className="field-static-value">{CONFIGURATION_TYPE_LABELS[configurationType]}</span>
          ) : (
            <select
              name="entertainment-wizard-config-type" value={configurationType}
              onChange={(e) => setConfigurationType(e.target.value as (typeof CONFIGURATION_TYPES)[number])}
            >
              {CONFIGURATION_TYPES.map((t) => (
                <option key={t} value={t}>
                  {CONFIGURATION_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          )}
        </label>

        <fieldset className="field">
          <legend>Lights</legend>
          {wizardData && (
            <>
              {hasAnyUnpositioned(wizardData.lights, wizardData) && (
                <p className="field-hint">
                  A ⚠️ means that light still needs positioning -- click it to go place it on
                  Overview's own canvas (this wizard closes, since you'll be switching tabs).
                </p>
              )}
              <LightPositionPicker
                options={wizardData.lights}
                placementData={wizardData}
                selectedLightIds={selectedLightIds}
                splitLightIds={splitLightIds}
                restGradientLightIds={restGradientLightIds}
                onToggle={toggleLight}
                onSetSegmentMode={setSegmentMode}
                onRequestPositioning={handleRequestPositioning}
              />
            </>
          )}
        </fieldset>

        {error && (
          <p role="alert" className="field">
            {error}
          </p>
        )}

        <div className="dialog-actions">
          <button
            type="submit"
            disabled={
              submitting ||
              !name.trim() ||
              (purpose === 'browserApi' && selectedLightIds.length === 0) ||
              selectedLightIds.length > MAX_ENTERTAINMENT_LIGHTS
            }
          >
            {submitting ? 'Creating…' : 'Create'}
          </button>
        </div>
      </form>
    </div>
  )
}
