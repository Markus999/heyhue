import { useEffect, useState } from 'react'
import { useBridgeResource } from '../hooks/useBridgeResource'
import { useMediaQuery } from '../hooks/useMediaQuery'
import {
  deleteDevice,
  getCurrentBridgeId,
  installDeviceUpdate,
  renameDevice,
  setLightColorTempV2,
  setLightColorV2,
  setLightDimmingV2,
  setLightFunction,
  setLightGradient,
  setLightPowerup,
  setPower,
  type BridgeSource,
} from '../lib/bridgeSource'
import type { GradientInfo } from '../hooks/useLightExtras'
import { DEVICE_CATEGORIES, DEVICE_CATEGORY_LABELS, type DeviceCategory } from '../lib/deviceCategory'
import { getDeviceUpdateList, versionClassFor, type DeviceUpdateEntry } from '../lib/deviceUpdates'
import { releaseLightsForChange, releaseLightsThrottled } from '../lib/releaseLights'
import { hueSatToRgb, lightEditColorState, rgbToXy } from '../lib/sceneColor'
import { AddDeviceForm } from './AddDeviceForm'
import { BatteryIndicator } from './BatteryIndicator'
import { DeviceVersionHistoryDialog } from './DeviceVersionHistoryDialog'
import { DeviceRoomEditDialog } from './DeviceRoomEditDialog'
import { LightEditDialog } from './LightEditDialog'
import { PowerSwitch } from './PowerSwitch'
import { RefreshSpinner } from './RefreshSpinner'
import { ResetDeviceDialog } from './ResetDeviceDialog'
import { ResourceIdButton } from './ResourceIdButton'
import { SwitchEditDialog } from './SwitchEditDialog'

interface UpdatesViewProps {
  source: BridgeSource
  bridgeData: Record<string, unknown> | null
  onBridgeDataChanged: () => void
  onRequestApiSandbox: (input: { resource: string; id?: string }) => void
}

function isUpdating(entry: DeviceUpdateEntry, pendingIds: Set<string>): boolean {
  return pendingIds.has(entry.deviceId) || entry.updateState === 'installing'
}

function canUpdate(entry: DeviceUpdateEntry): boolean {
  return (
    !!entry.updateId &&
    (entry.updateState === 'update_available' ||
      entry.updateState === 'ready_to_install' ||
      entry.updateState === 'install_failed')
  )
}

function groupByCategory(entries: DeviceUpdateEntry[]): [DeviceCategory, DeviceUpdateEntry[]][] {
  return DEVICE_CATEGORIES.map(
    (category): [DeviceCategory, DeviceUpdateEntry[]] => [
      category,
      entries.filter((entry) => entry.category === category),
    ],
  ).filter(([, categoryEntries]) => categoryEntries.length > 0)
}

export function UpdatesView({ source, bridgeData, onBridgeDataChanged, onRequestApiSandbox }: UpdatesViewProps) {
  const { data, error, loading, refetch } = useBridgeResource(source, getDeviceUpdateList)
  const [pendingUpdateIds, setPendingUpdateIds] = useState<Set<string>>(new Set())
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  const [pendingReset, setPendingReset] = useState<DeviceUpdateEntry | null>(null)
  const [bridgesTab, setBridgesTab] = useState<'list' | 'form'>('list')
  const isDesktop = useMediaQuery('(min-width: 721px)')
  const [bridgeId, setBridgeId] = useState<string | null>(null)
  useEffect(() => {
    let cancelled = false
    void getCurrentBridgeId(source).then((id) => {
      if (!cancelled) setBridgeId(id)
    })
    return () => {
      cancelled = true
    }
  }, [source])
  const [versionHistoryTarget, setVersionHistoryTarget] = useState<{
    deviceId: string
    name: string
    updateState: DeviceUpdateEntry['updateState']
  } | null>(null)
  const [switchEditTarget, setSwitchEditTarget] = useState<{ deviceId: string; name: string } | null>(null)
  const [roomEditTarget, setRoomEditTarget] = useState<{ deviceId: string; name: string } | null>(null)
  const [lightEditDeviceId, setLightEditDeviceId] = useState<string | null>(null)
  const lightEditEntry = data?.find((entry) => entry.deviceId === lightEditDeviceId) ?? null
  const lightEditColor = lightEditColorState(lightEditEntry?.light)

  useEffect(() => {
    if (!data?.some((entry) => entry.updateState === 'installing')) return
    const timer = setTimeout(() => refetch(), 4000)
    return () => clearTimeout(timer)
  }, [data, refetch])

  const lights = (bridgeData?.lights as Record<string, { state?: { on?: boolean; reachable?: boolean } }> | undefined) ?? {}
  const sensors = (bridgeData?.sensors as Record<string, { config?: { on?: boolean; reachable?: boolean } }> | undefined) ?? {}

  const handleUpdate = async (entry: DeviceUpdateEntry) => {
    if (!entry.updateId) return
    setRowErrors((prev) => ({ ...prev, [entry.deviceId]: '' }))
    setPendingUpdateIds((prev) => new Set(prev).add(entry.deviceId))
    try {
      await installDeviceUpdate(source, entry.updateId)
      refetch()
    } catch (err) {
      setRowErrors((prev) => ({
        ...prev,
        [entry.deviceId]: err instanceof Error ? err.message : 'Failed to start the update',
      }))
    } finally {
      setPendingUpdateIds((prev) => {
        const next = new Set(prev)
        next.delete(entry.deviceId)
        return next
      })
    }
  }

  const handleConfirmReset = async () => {
    if (!pendingReset) return
    await deleteDevice(source, pendingReset.deviceId)
    refetch()
  }

  const releaseLight = (lightId: string) => releaseLightsThrottled(source, lightId, [lightId])

  const handlePickLightColor = async (hue: number, sat: number) => {
    if (!lightEditEntry?.light) return
    const [r, g, b] = hueSatToRgb(hue, sat)
    const [x, y] = rgbToXy(r, g, b)
    await releaseLight(lightEditEntry.light.id)
    await setLightColorV2(source, lightEditEntry.light.id, { x, y })
    refetch()
  }

  const handlePickLightColorTemp = async (mirek: number) => {
    if (!lightEditEntry?.light) return
    await releaseLight(lightEditEntry.light.id)
    await setLightColorTempV2(source, lightEditEntry.light.id, mirek)
    refetch()
  }

  const handlePickLightBrightness = async (bri: number) => {
    if (!lightEditEntry?.light) return
    await releaseLight(lightEditEntry.light.id)
    await setLightDimmingV2(source, lightEditEntry.light.id, Math.round((bri / 254) * 100))
    refetch()
  }

  const handlePickLightFunction = async (fn: string) => {
    if (!lightEditEntry?.light) return
    await setLightFunction(source, lightEditEntry.light.id, fn)
    refetch()
  }

  const handlePickLightPowerup = async (powerup: Record<string, unknown>) => {
    if (!lightEditEntry?.light) return
    await setLightPowerup(source, lightEditEntry.light.id, powerup)
    refetch()
  }

  const handlePickLightGradient: (points: GradientInfo['points'], mode: string) => Promise<void> = async (points, mode) => {
    if (!lightEditEntry?.light) return
    await releaseLight(lightEditEntry.light.id)
    await setLightGradient(source, lightEditEntry.light.id, points, mode)
    refetch()
  }

  const handlePickLightName = async (name: string) => {
    if (!lightEditEntry) return
    await renameDevice(source, lightEditEntry.deviceId, name)
    refetch()
  }

  const lightGradient: GradientInfo | undefined = lightEditEntry?.light?.gradient
    ? {
        pointsCapable: lightEditEntry.light.gradient.points_capable ?? 5,
        modeValues: lightEditEntry.light.gradient.mode_values ?? ['interpolated_palette'],
        points: lightEditEntry.light.gradient.points ?? [],
        mode: lightEditEntry.light.gradient.mode ?? 'interpolated_palette',
      }
    : undefined

  return (
    <div>
      {loading && !data && <p role="status">Loading devices…</p>}

      {error && (
        <div role="alert">
          <p>Failed to load devices: {error.message}</p>
          <button type="button" onClick={refetch}>
            Retry
          </button>
        </div>
      )}

      {data && (
        <div className="device-categories">
          {groupByCategory(data)
            .filter(([category]) => bridgesTab === 'list' || category === 'bridges')
            .map(([category, entries]) => (
            <section key={category} className="device-category">
              <div className="box-tabs">
                {category === 'bridges' ? (
                  <>
                    <button type="button" className={bridgesTab === 'list' ? 'active' : undefined} onClick={() => setBridgesTab('list')}>
                      {DEVICE_CATEGORY_LABELS[category]}
                    </button>
                    <button type="button" className={bridgesTab === 'form' ? 'active' : undefined} onClick={() => setBridgesTab('form')}>
                      Add device
                    </button>
                  </>
                ) : (
                  <button type="button" className="active" disabled>
                    {DEVICE_CATEGORY_LABELS[category]} ({entries.length})
                  </button>
                )}
              </div>
              {category === 'bridges' && bridgesTab === 'form' ? (
                <div className="content-box">
                  <AddDeviceForm
                    source={source}
                    onClose={() => setBridgesTab('list')}
                    onCreated={() => {
                      refetch()
                      onBridgeDataChanged()
                      setBridgesTab('list')
                    }}
                  />
                </div>
              ) : (
                <div className="content-box">
                  {entries.map((entry) => (
                    <DeviceRow
                      key={entry.deviceId}
                      entry={entry}
                      lights={lights}
                      sensors={sensors}
                      isDesktop={isDesktop}
                      updating={isUpdating(entry, pendingUpdateIds)}
                      error={rowErrors[entry.deviceId]}
                      onToggle={async (nextOn) => {
                        if (!entry.v1) return
                        if (entry.light) await releaseLightsForChange(source, [entry.light.id])
                        await setPower(source, entry.v1.type, entry.v1.id, nextOn)
                        await new Promise((resolve) => setTimeout(resolve, 400))
                        onBridgeDataChanged()
                      }}
                      onUpdate={() => void handleUpdate(entry)}
                      onReset={() => setPendingReset(entry)}
                      onRequestApiSandbox={onRequestApiSandbox}
                      onShowVersionHistory={() =>
                        setVersionHistoryTarget({ deviceId: entry.deviceId, name: entry.name, updateState: entry.updateState })
                      }
                      onEdit={() => {
                        if (entry.category === 'switches') setSwitchEditTarget({ deviceId: entry.deviceId, name: entry.name })
                        else if (entry.category === 'plugs' || entry.category === 'sensors' || entry.category === 'lights') {
                          setRoomEditTarget({ deviceId: entry.deviceId, name: entry.name })
                        }
                      }}
                      onEditLight={() => setLightEditDeviceId(entry.deviceId)}
                    />
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>
      )}

      <ResetDeviceDialog
        open={pendingReset !== null}
        deviceName={pendingReset?.name ?? ''}
        modelId={pendingReset?.model}
        onCancel={() => setPendingReset(null)}
        onConfirm={handleConfirmReset}
      />

      <DeviceVersionHistoryDialog
        open={versionHistoryTarget !== null}
        bridgeId={bridgeId}
        deviceId={versionHistoryTarget?.deviceId ?? null}
        deviceName={versionHistoryTarget?.name ?? ''}
        updateState={versionHistoryTarget?.updateState}
        onClose={() => setVersionHistoryTarget(null)}
      />

      <SwitchEditDialog
        open={switchEditTarget !== null}
        source={source}
        deviceId={switchEditTarget?.deviceId ?? ''}
        deviceName={switchEditTarget?.name ?? ''}
        onSaved={refetch}
        onClose={() => setSwitchEditTarget(null)}
      />

      <DeviceRoomEditDialog
        open={roomEditTarget !== null}
        source={source}
        deviceId={roomEditTarget?.deviceId ?? ''}
        deviceName={roomEditTarget?.name ?? ''}
        onSaved={refetch}
        onClose={() => setRoomEditTarget(null)}
      />

      <LightEditDialog
        open={lightEditDeviceId !== null}
        initialHue={lightEditColor.hue}
        initialSat={lightEditColor.sat}
        initialCt={lightEditColor.mirek}
        initialColorMode={lightEditColor.mirekValid ? 'ct' : undefined}
        ctRange={lightEditColor.ctRange}
        initialBri={Math.max(1, Math.round(((lightEditEntry?.light?.dimming?.brightness ?? 100) / 100) * 254))}
        gradient={lightGradient}
        onClose={() => setLightEditDeviceId(null)}
        onPickColor={handlePickLightColor}
        onPickColorTemp={handlePickLightColorTemp}
        onPickBrightness={handlePickLightBrightness}
        onPickGradient={handlePickLightGradient}
        lightConfig={{
          initialFunction: lightEditEntry?.light?.metadata?.function,
          initialPowerupPreset: lightEditEntry?.light?.powerup?.preset,
          onPickFunction: handlePickLightFunction,
          onPickPowerup: handlePickLightPowerup,
        }}
        name={lightEditEntry ? { value: lightEditEntry.name, onRename: handlePickLightName } : undefined}
      />
    </div>
  )
}

function v1StateFor(
  entry: DeviceUpdateEntry,
  lights: Record<string, { state?: { on?: boolean; reachable?: boolean } }>,
  sensors: Record<string, { config?: { on?: boolean; reachable?: boolean } }>,
): { on: boolean; unreachable: boolean } {
  if (!entry.v1) return { on: false, unreachable: false }
  if (entry.v1.type === 'lights') {
    const v1Entry = lights[entry.v1.id]
    return { on: Boolean(v1Entry?.state?.on), unreachable: v1Entry?.state?.reachable === false }
  }
  const v1Entry = sensors[entry.v1.id]
  return { on: Boolean(v1Entry?.config?.on), unreachable: v1Entry?.config?.reachable === false }
}

function editLabelFor(category: DeviceCategory): string {
  if (category === 'switches') return 'Edit switch settings'
  if (category === 'plugs') return 'Edit smart plug settings'
  return 'Edit sensor settings'
}

function DeviceRow({
  entry,
  lights,
  sensors,
  isDesktop,
  updating,
  error,
  onToggle,
  onUpdate,
  onReset,
  onRequestApiSandbox,
  onShowVersionHistory,
  onEdit,
  onEditLight,
}: {
  entry: DeviceUpdateEntry
  lights: Record<string, { state?: { on?: boolean; reachable?: boolean } }>
  sensors: Record<string, { config?: { on?: boolean; reachable?: boolean } }>
  isDesktop: boolean
  updating: boolean
  error?: string
  onToggle: (on: boolean) => Promise<void>
  onUpdate: () => void
  onReset: () => void
  onRequestApiSandbox: (input: { resource: string; id?: string }) => void
  onShowVersionHistory: () => void
  onEdit: () => void
  onEditLight: () => void
}) {
  const { on, unreachable } = v1StateFor(entry, lights, sensors)
  const hasBattery = entry.batteryLevel !== undefined || entry.batteryState !== undefined

  const label = (
    <span className="device-row-label">
      {entry.name}
      {entry.model && <span className="entry-label-type"> ({entry.model})</span>}
    </span>
  )

  const roomSlot =
    entry.category === 'lights' || entry.category === 'plugs' || entry.category === 'sensors' ? (
      <button
        type="button"
        className={`device-row-room device-row-room-button${entry.roomName ? '' : ' device-row-room-unassigned'}`}
        aria-label={entry.roomName ? `Change ${entry.name}'s room` : `Assign ${entry.name} to a room`}
        onClick={(e) => {
          e.stopPropagation()
          onEdit()
        }}
      >
        {entry.roomName || 'Assign room'}
      </button>
    ) : (
      <span className="device-row-room">{entry.roomName}</span>
    )

  const switchSlot = (
    <span className="device-row-switch">{entry.v1 && <PowerSwitch on={on} onToggle={onToggle} />}</span>
  )

  const idSlot = (
    <ResourceIdButton resource="device" id={entry.deviceId} onRequestApiSandbox={onRequestApiSandbox} />
  )

  const indicatorSlot = (() => {
    if (entry.category === 'lights') {
      return (
        <span className="device-row-indicator-group">
          {entry.lightColor && <span className="device-row-color-swatch" style={{ background: entry.lightColor }} aria-hidden="true" />}
          <button
            type="button"
            className="icon-button"
            aria-label="Edit light"
            onClick={(e) => {
              e.stopPropagation()
              onEditLight()
            }}
          >
            ✎
          </button>
        </span>
      )
    }
    if (entry.category === 'switches' || entry.category === 'plugs' || entry.category === 'sensors') {
      return (
        <button
          type="button"
          className="icon-button"
          aria-label={editLabelFor(entry.category)}
          onClick={(e) => {
            e.stopPropagation()
            onEdit()
          }}
        >
          ✎
        </button>
      )
    }
    return <span className="device-row-indicator-slot" aria-hidden="true" />
  })()

  const unreachableFlag = unreachable && <span className="device-row-unreachable">Unreachable</span>

  const batterySlot = hasBattery && <BatteryIndicator level={entry.batteryLevel} state={entry.batteryState} />

  const updateControl = updating ? (
    <RefreshSpinner label="Installing update" />
  ) : (
    canUpdate(entry) && (
      <button type="button" onClick={onUpdate}>
        {entry.updateState === 'install_failed' ? 'Retry update' : 'Update'}
      </button>
    )
  )

  const version = (
    <button
      type="button"
      className={`device-version device-version-button ${versionClassFor(entry.updateState)}`}
      title="Show version history"
      onClick={(e) => {
        e.stopPropagation()
        onShowVersionHistory()
      }}
    >
      {entry.version ?? 'unknown'}
    </button>
  )

  return (
    <div className="device-row-wrap">
      {isDesktop ? (
        <div className="device-row device-row-grid">
          {switchSlot}
          {indicatorSlot}
          {label}
          {roomSlot}
          <span className="device-row-unreachable-slot">{unreachableFlag}</span>
          {version}
          <span className="device-row-battery-slot">{batterySlot}</span>
          <span className="device-row-update-slot">{updateControl}</span>
          {idSlot}
          <button type="button" className="button-danger device-row-remove" onClick={onReset}>
            Reset
          </button>
        </div>
      ) : (
        <div className="mobile-row-stack">
          <div className="mobile-row-stack-content">
            <div className="device-row-label-line">
              {switchSlot}
              {indicatorSlot}
              {label}
            </div>
            {idSlot}
            <div className="device-row-secondary">
              {roomSlot}
              {version}
              {unreachableFlag}
              {batterySlot}
              {updateControl}
            </div>
          </div>
          <button type="button" className="icon-button mobile-row-stack-action" aria-label="Reset" onClick={onReset}>
            ✕
          </button>
        </div>
      )}

      {error && (
        <p role="alert" className="entry-notice">
          {error}
        </p>
      )}
    </div>
  )
}
