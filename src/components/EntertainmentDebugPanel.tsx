import { useEffect, useMemo, useState } from 'react'
import {
  getEntertainmentSessions,
  stopEntertainmentStream as stopLiveStream,
  type EntertainmentSessionDebug,
} from '../api/hueEntertainmentStream'
import { useBridgeResource } from '../hooks/useBridgeResource'
import { type BridgeEntertainmentConfiguration, type BridgeSource } from '../lib/bridgeSource'
import { fetchLightPlacementData, getChannelLightTargets } from '../lib/entertainmentPlacement'
import { CopyButton } from './CopyButton'

function channelLightNames(
  config: BridgeEntertainmentConfiguration | undefined,
  lightNameById: Map<string, string>,
  entertainmentServiceIdByLightId: Map<string, string> | undefined,
): Map<number, string> {
  const result = new Map<number, string>()
  if (!config) return result
  for (const { channelId, lightIds } of getChannelLightTargets(config, entertainmentServiceIdByLightId)) {
    if (lightIds.length > 0) result.set(channelId, lightIds.map((id) => lightNameById.get(id) ?? id).join(' + '))
  }
  return result
}

export function EntertainmentStreamingDebugPanel({
  source,
  configs,
}: {
  source: BridgeSource
  configs: BridgeEntertainmentConfiguration[]
}) {
  const [sessions, setSessions] = useState<EntertainmentSessionDebug[]>([])
  const [now, setNow] = useState(() => Date.now())
  const [stoppingId, setStoppingId] = useState<string | null>(null)
  const { data: placementData } = useBridgeResource(source, fetchLightPlacementData)
  const lightNameById = useMemo(
    () => new Map((placementData?.lights ?? []).map((l) => [l.id, l.name])),
    [placementData],
  )

  useEffect(() => {
    let cancelled = false
    const poll = () => {
      void getEntertainmentSessions().then((data) => {
        // oxlint-disable-next-line react/set-state-in-effect -- polling loop, not a one-time mount sync
        if (!cancelled) {
          setSessions(data)
          setNow(Date.now())
        }
      })
    }
    poll()
    const id = setInterval(poll, 1000)
    return () => {
      cancelled = true
      clearInterval(id)
    }
  }, [])

  const currentBridgeIp = source.kind === 'local' ? source.bridgeIp : null

  const handleStop = (configId: string) => {
    setStoppingId(configId)
    void stopLiveStream(configId)
      .then(() => getEntertainmentSessions())
      .then((data) => {
        setSessions(data)
        setNow(Date.now())
      })
      .finally(() => setStoppingId(null))
  }

  return (
    <>
      {sessions.length === 0 && <p className="field-hint">No DTLS sessions open anywhere right now.</p>}
      {sessions.map((s) => {
        const config = configs.find((c) => c.id === s.configId)
        const belongsHere = currentBridgeIp !== null && s.ip === currentBridgeIp
        const names = belongsHere
          ? channelLightNames(config, lightNameById, placementData?.entertainmentServiceIdByLightId)
          : new Map<number, string>()
        return (
          <div key={s.configId} className="field-hint">
            <strong>{config?.metadata?.name ?? s.configId}</strong>
            {' -- '}
            {belongsHere ? s.ip : `${s.ip} (not this bridge)`}
            {s.paused && <span className="entry-notice"> -- paused</span>}
            {s.lastError ? (
              <span className="entry-notice"> -- send failing: {s.lastError}</span>
            ) : s.lastSentAt ? (
              ` -- last sent ${Math.max(0, Math.round((now - s.lastSentAt) / 1000))}s ago`
            ) : (
              ' -- no frame sent yet (set a color first)'
            )}{' '}
            <button type="button" onClick={() => handleStop(s.configId)} disabled={stoppingId === s.configId}>
              {stoppingId === s.configId ? 'Stopping…' : 'Stop'}
            </button>
            <div className="entertainment-debug-columns">
              <div className="raw-json-wrap">
                <CopyButton getText={() => JSON.stringify(s.channels, null, 2)} />
                <pre className="group-entry-raw">{JSON.stringify(s.channels, null, 2)}</pre>
              </div>
              <div className="entertainment-debug-swatches">
                {s.channels.map((c) => (
                  <div key={c.channelId} className="entertainment-debug-swatch-row">
                    <span
                      className="entertainment-debug-swatch"
                      style={{ backgroundColor: `rgb(${c.r}, ${c.g}, ${c.b})` }}
                    />
                    {names.get(c.channelId) ?? `channel ${c.channelId}`}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )
      })}
    </>
  )
}
