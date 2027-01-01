import { useEffect, useState } from 'react'
import { listKnownBridges, type KnownBridge } from '../api/hueRemote'
import {
  getActiveStressTestRun,
  getLatestStressTestRun,
  listStressTestEndpoints,
  startStressTest,
  stopStressTest,
  type StressTestEndpoint,
  type StressTestRun,
} from '../api/hueStressTest'

const POLL_INTERVAL_MS = 1000

function formatBytes(bytes: number | null): string {
  if (bytes === null) return '—'
  if (bytes < 1024) return `${bytes} B`
  return `${(bytes / 1024).toFixed(1)} KB`
}

function formatWhen(ms: number | null): string {
  if (ms === null) return 'never'
  return new Date(ms).toLocaleString()
}

function describeEndpointResult(endpoint: StressTestEndpoint): string {
  if (endpoint.status === 'untested') return 'untested'
  const parts: string[] = []
  if (endpoint.bestSurvivedRatePerMinute) parts.push(`survived ${endpoint.bestSurvivedRatePerMinute}/min`)
  if (endpoint.diedAtRatePerMinute) parts.push(`died at ${endpoint.diedAtRatePerMinute}/min (${endpoint.diedStatus ?? '?'})`)
  return parts.length > 0 ? parts.join(', ') : 'tested'
}

export function StressTestPanel() {
  const [endpoints, setEndpoints] = useState<StressTestEndpoint[]>([])
  const [bridges, setBridges] = useState<KnownBridge[]>([])
  const [selectedBridgeId, setSelectedBridgeId] = useState<string | null>(null)
  const [selectedResource, setSelectedResource] = useState<string | null>(null)
  const [activeRun, setActiveRun] = useState<StressTestRun | null>(null)
  const [latestRun, setLatestRun] = useState<StressTestRun | null>(null)
  const [startRatePerMinute, setStartRatePerMinute] = useState(30)
  const [stageMinutes, setStageMinutes] = useState(5)
  const [maxStages, setMaxStages] = useState(2)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const refreshEndpoints = () => {
    listStressTestEndpoints()
      .then(setEndpoints)
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load endpoints.'))
  }

  useEffect(() => {
    Promise.all([listStressTestEndpoints(), listKnownBridges(), getActiveStressTestRun()])
      .then(([loadedEndpoints, loadedBridges, active]) => {
        setEndpoints(loadedEndpoints)
        setBridges(loadedBridges)
        setSelectedBridgeId(loadedBridges[0]?.bridgeId ?? null)
        setActiveRun(active)
        if (active) setSelectedResource(active.resource)
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load stress test state.'))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    if (!activeRun || activeRun.outcome !== 'running') return
    const interval = setInterval(() => {
      getActiveStressTestRun()
        .then((run) => {
          setActiveRun(run)
          if (!run || run.outcome !== 'running') {
            refreshEndpoints()
            if (selectedResource) getLatestStressTestRun(selectedResource).then(setLatestRun).catch(() => {})
          }
        })
        .catch(() => {})
    }, POLL_INTERVAL_MS)
    return () => clearInterval(interval)
  }, [activeRun, selectedResource])

  useEffect(() => {
    if (!selectedResource) {
      // oxlint-disable-next-line react/set-state-in-effect -- resetting to null when nothing's selected is intentional here
      setLatestRun(null)
      return
    }
    getLatestStressTestRun(selectedResource)
      .then(setLatestRun)
      .catch(() => setLatestRun(null))
  }, [selectedResource])

  const handleSelect = (resource: string) => {
    setSelectedResource(resource)
    setError(null)
  }

  const handleStart = async () => {
    if (!selectedBridgeId || !selectedResource) return
    setError(null)
    try {
      await startStressTest({
        bridgeId: selectedBridgeId,
        resource: selectedResource,
        startRatePerMinute,
        stageMinutes,
        maxStages,
      })
      const active = await getActiveStressTestRun()
      setActiveRun(active)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start stress test.')
    }
  }

  const handleStop = async () => {
    setError(null)
    try {
      await stopStressTest()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to stop stress test.')
    }
  }

  const runForSelected = activeRun?.resource === selectedResource ? activeRun : null
  const displayRun = runForSelected ?? latestRun

  return (
    <div>
      <p className="field-hint settings-intro">
        Deliberately pushes GET requests at one bridge resource type, at an increasing rate, to find
        where it actually breaks -- entirely separate from the app's own normal request queue (this
        tool exists specifically to exceed it). GET-only, never PUT/POST -- no risk to real state.
        Always manually started and stopped here, never scheduled. A run ramps in stages (the rate
        doubling each stage) until it dies (a 429, or repeated errors) or runs out of stages, at which
        point it's recorded as the current best-known result for that endpoint below.
      </p>
      {error && <p role="alert">{error}</p>}
      {loading ? (
        <p className="field-hint">Loading…</p>
      ) : (
        <>
          <table className="queue-entry-table">
            <thead>
              <tr>
                <th>Resource</th>
                <th>Result so far</th>
                <th>Last tested</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {endpoints.map((endpoint) => (
                <tr key={endpoint.resource}>
                  <td>{endpoint.resource}</td>
                  <td>{describeEndpointResult(endpoint)}</td>
                  <td>{formatWhen(endpoint.lastTestedAt)}</td>
                  <td>
                    <button type="button" onClick={() => handleSelect(endpoint.resource)} disabled={activeRun?.outcome === 'running' && activeRun.resource !== endpoint.resource}>
                      {selectedResource === endpoint.resource ? 'Selected' : 'Select'}
                    </button>
                  </td>
                </tr>
              ))}
              {endpoints.length === 0 && (
                <tr>
                  <td colSpan={4} className="entry-notice entry-notice-neutral">
                    No endpoints found -- pair to a local bridge first.
                  </td>
                </tr>
              )}
            </tbody>
          </table>

          {selectedResource && (
            <div className="stress-test-runner">
              <h4>{selectedResource}</h4>

              {bridges.length > 1 && (
                <label className="field">
                  <span>Bridge</span>
                  <select
                    name="stress-test-bridge"
                    value={selectedBridgeId ?? ''}
                    onChange={(e) => setSelectedBridgeId(e.target.value)}
                    disabled={activeRun?.outcome === 'running'}
                  >
                    {bridges.map((bridge) => (
                      <option key={bridge.bridgeId} value={bridge.bridgeId}>
                        {bridge.bridgeId} ({bridge.ip})
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {runForSelected?.outcome === 'running' ? (
                <>
                  <p className="field-hint">
                    Stage {runForSelected.stages.at(-1)?.stageIndex ?? 0 + 1} -- {runForSelected.stages.at(-1)?.ratePerMinute ?? runForSelected.startRatePerMinute}{' '}
                    req/min
                  </p>
                  <div className="header-button-row settings-button-row">
                    <button type="button" className="button-danger" onClick={() => void handleStop()}>
                      Stop
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="settings-row">
                    <label className="field">
                      <span>Start rate (req/min)</span>
                      <input
                        type="number"
                        name="stress-test-start-rate"
                        min={1}
                        value={startRatePerMinute}
                        onChange={(e) => setStartRatePerMinute(Number(e.target.value))}
                      />
                    </label>
                    <label className="field">
                      <span>Stage length (minutes)</span>
                      <input
                        type="number"
                        name="stress-test-stage-minutes"
                        min={1}
                        value={stageMinutes}
                        onChange={(e) => setStageMinutes(Number(e.target.value))}
                      />
                    </label>
                    <label className="field">
                      <span>Max stages</span>
                      <input
                        type="number"
                        name="stress-test-max-stages"
                        min={1}
                        value={maxStages}
                        onChange={(e) => setMaxStages(Number(e.target.value))}
                      />
                    </label>
                  </div>
                  <p className="field-hint">
                    Rate doubles each stage ({startRatePerMinute} → {startRatePerMinute * 2 ** (maxStages - 1)} req/min across {maxStages} stage
                    {maxStages === 1 ? '' : 's'}, {stageMinutes} min each -- {stageMinutes * maxStages} min total if it survives every stage).
                  </p>
                  <div className="header-button-row settings-button-row">
                    <button type="button" onClick={() => void handleStart()} disabled={!selectedBridgeId || activeRun?.outcome === 'running'}>
                      Start
                    </button>
                  </div>
                </>
              )}

              {displayRun && displayRun.stages.length > 0 && (
                <>
                  <h4>{runForSelected?.outcome === 'running' ? 'Live progress' : 'Last run'}</h4>
                  <table className="queue-entry-table">
                    <thead>
                      <tr>
                        <th>Stage</th>
                        <th>Rate (req/min)</th>
                        <th>Sent</th>
                        <th>Failed</th>
                        <th>Avg size</th>
                        <th>Outcome</th>
                      </tr>
                    </thead>
                    <tbody>
                      {displayRun.stages.map((stage) => (
                        <tr key={stage.id}>
                          <td>{stage.stageIndex + 1}</td>
                          <td>{stage.ratePerMinute}</td>
                          <td>{stage.requestsSent}</td>
                          <td>{stage.requestsFailed}</td>
                          <td>{formatBytes(stage.avgResponseBytes)}</td>
                          <td className={stage.diedStatus ? 'queue-entry-running' : undefined}>
                            {stage.diedStatus ? `died (${stage.diedStatus})` : 'ok'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
