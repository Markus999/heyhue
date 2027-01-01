import https from 'node:https'
import {
  createStressTestRun,
  createStressTestStage,
  finishStressTestRun,
  getBridge,
  updateStressTestStage,
  upsertStressTestEndpointResult,
} from './db.js'
import { insecureAgent } from './discovery.js'

const STRESS_TIMEOUT_MS = 10_000
const DEATH_STREAK_THRESHOLD = 3

function rawGet(ip, resource, appKey) {
  return new Promise((resolve) => {
    const startedAt = Date.now()
    const req = https.request(
      `https://${ip}/clip/v2/resource/${resource}`,
      { method: 'GET', agent: insecureAgent, timeout: STRESS_TIMEOUT_MS, headers: { 'hue-application-key': appKey } },
      (res) => {
        let bytes = 0
        res.on('data', (chunk) => {
          bytes += chunk.length
        })
        res.on('end', () => resolve({ status: res.statusCode, bytes, durationMs: Date.now() - startedAt }))
      },
    )
    req.on('timeout', () => {
      req.destroy()
      resolve({ status: null, bytes: 0, durationMs: Date.now() - startedAt })
    })
    req.on('error', () => resolve({ status: null, bytes: 0, durationMs: Date.now() - startedAt }))
    req.end()
  })
}

let activeRun = null

export function getActiveStressRun() {
  if (!activeRun) return null
  return {
    runId: activeRun.runId,
    resource: activeRun.resource,
    bridgeId: activeRun.bridgeId,
    stageIndex: activeRun.currentStageIndex,
    ratePerMinute: activeRun.currentRatePerMinute,
  }
}

export function stopActiveStressRun() {
  if (!activeRun) return false
  activeRun.cancelled = true
  return true
}

export async function startStressRun({ bridgeId, resource, startRatePerMinute, stageMinutes, maxStages }) {
  if (activeRun) throw new Error('A stress test is already running -- stop it first.')
  const bridge = getBridge(bridgeId)
  if (!bridge) throw new Error('Unknown bridge.')

  const runId = createStressTestRun({ bridgeId, resource, startRatePerMinute, stageMinutes, maxStages })
  activeRun = { runId, resource, bridgeId, cancelled: false, currentStageIndex: 0, currentRatePerMinute: startRatePerMinute }
  void runStages(bridge, resource, runId, startRatePerMinute, stageMinutes, maxStages)
  return runId
}

async function runStages(bridge, resource, runId, startRatePerMinute, stageMinutes, maxStages) {
  let died = false
  let diedStatus = null
  let finalRate = startRatePerMinute

  for (let stageIndex = 0; stageIndex < maxStages; stageIndex++) {
    if (activeRun.cancelled) break
    const ratePerMinute = startRatePerMinute * 2 ** stageIndex
    activeRun.currentStageIndex = stageIndex
    activeRun.currentRatePerMinute = ratePerMinute
    finalRate = ratePerMinute

    const result = await runStage(bridge, resource, runId, stageIndex, ratePerMinute, stageMinutes)
    if (result.died) {
      died = true
      diedStatus = result.diedStatus
      break
    }
    if (activeRun.cancelled) break
  }

  const outcome = died ? 'died' : activeRun.cancelled ? 'stopped' : 'survived'
  finishStressTestRun(runId, { outcome, diedStatus })
  if (outcome !== 'stopped') {
    upsertStressTestEndpointResult(resource, { outcome, ratePerMinuteReached: finalRate, diedStatus, runId })
  }
  activeRun = null
}

function runStage(bridge, resource, runId, stageIndex, ratePerMinute, stageMinutes) {
  return new Promise((resolve) => {
    const stageId = createStressTestStage({ runId, stageIndex, ratePerMinute })
    const intervalMs = Math.max(1, Math.round(60_000 / ratePerMinute))
    const stageDurationMs = stageMinutes * 60_000
    const startedAt = Date.now()

    let requestsSent = 0
    let requestsSucceeded = 0
    let requestsFailed = 0
    let totalBytes = 0
    let minBytes = null
    let maxBytes = null
    let consecutiveFailures = 0
    let died = false
    let diedStatus = null
    let inFlight = 0
    let settled = false

    const persist = () => {
      updateStressTestStage(stageId, {
        requestsSent,
        requestsSucceeded,
        requestsFailed,
        avgResponseBytes: requestsSucceeded > 0 ? Math.round(totalBytes / requestsSucceeded) : null,
        minResponseBytes: minBytes,
        maxResponseBytes: maxBytes,
        actualDurationMs: Date.now() - startedAt,
        diedStatus,
      })
    }

    const finish = () => {
      if (settled) return
      settled = true
      clearInterval(timer)
      persist()
      resolve({ died, diedStatus })
    }

    const timer = setInterval(() => {
      const elapsed = Date.now() - startedAt
      if (activeRun.cancelled || died || elapsed >= stageDurationMs) {
        if (inFlight === 0) finish()
        return
      }
      requestsSent++
      inFlight++
      rawGet(bridge.ip, resource, bridge.appKey).then((result) => {
        inFlight--
        const ok = result.status !== null && result.status < 400
        if (ok) {
          requestsSucceeded++
          consecutiveFailures = 0
          totalBytes += result.bytes
          minBytes = minBytes === null ? result.bytes : Math.min(minBytes, result.bytes)
          maxBytes = maxBytes === null ? result.bytes : Math.max(maxBytes, result.bytes)
        } else {
          requestsFailed++
          consecutiveFailures++
          if (result.status === 429 || consecutiveFailures >= DEATH_STREAK_THRESHOLD) {
            died = true
            diedStatus = result.status ?? 0
          }
        }
        persist()
        if (died || (Date.now() - startedAt >= stageDurationMs && inFlight === 0)) finish()
      })
    }, intervalMs)
  })
}
