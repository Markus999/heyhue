import { getSetting } from './db.js'
import { decryptFlatSecret } from './settingsSecrets.js'
import { resolveOwner } from './resourceNameCache.js'

let newrelic = null
try {
  newrelic = (await import('newrelic')).default
} catch (err) {
  if (err.code !== 'MODULE_NOT_FOUND' && err.code !== 'ERR_MODULE_NOT_FOUND') throw err
}

if (newrelic && !newrelic.agent && getSetting('newRelicEnabled')) {
  console.error('[heyhue-server] New Relic is enabled in Settings but its agent did not start -- see data/logs/newrelic_agent.log')
}

export function recordEventStreamItem(bridgeId, containerType, item) {
  newrelic?.recordCustomEvent('HueEventStreamItem', {
    bridgeId,
    containerType,
    resourceType: item.type,
    resourceId: item.id,
    rawJson: JSON.stringify(item),
    ...resolveOwner(bridgeId, item.owner),
  })
}

export function recordAutomationActionFired(action, ctx, success, errorMessage) {
  newrelic?.recordCustomEvent('HueAutomationActionFired', {
    automationId: ctx.automationId ?? null,
    automationName: ctx.automationName ?? null,
    actionType: action.type,
    ...(action.type === 'module' ? { moduleId: action.moduleId } : {}),
    ...(ctx.bridgeId ? { bridgeId: ctx.bridgeId } : {}),
    success,
    ...(errorMessage ? { errorMessage } : {}),
  })
}

export function recordBridgeHealthChanged(bridgeId, state, since, downtimeMs) {
  newrelic?.recordCustomEvent('HueBridgeHealthChanged', {
    bridgeId,
    state,
    since,
    ...(downtimeMs != null ? { downtimeMs } : {}),
  })
}

export function recordEventstreamHeartbeat(bridgeId) {
  newrelic?.recordCustomEvent('HeyHueEventstreamHeartbeat', { bridgeId })
}

export function recordTelegramCommand(command, arg, success, errorMessage) {
  newrelic?.recordCustomEvent('HueTelegramBotCommand', {
    command,
    ...(arg ? { arg } : {}),
    success,
    ...(errorMessage ? { errorMessage } : {}),
  })
}

export function recordEntertainmentHandshakeResult(success, source = 'manual') {
  bumpEntertainmentCounter('Custom/Hue/Entertainment/Handshake', { source, outcome: success ? 'succeeded' : 'failed' })
}

export function recordEntertainmentPacketSent(success, source = 'manual') {
  bumpEntertainmentCounter('Custom/Hue/Entertainment/Packet', { source, outcome: success ? 'sent' : 'failed' })
}

const pendingEntertainmentCounts = new Map()
let entertainmentMetricsWindowStartedAt = Date.now()
let entertainmentMetricsFlushTimer = null
const ENTERTAINMENT_METRICS_FLUSH_INTERVAL_MS = 30_000

function bumpEntertainmentCounter(name, attributes) {
  const key = `${name}|${JSON.stringify(attributes)}`
  const existing = pendingEntertainmentCounts.get(key)
  if (existing) existing.count++
  else pendingEntertainmentCounts.set(key, { name, attributes, count: 1 })
  if (!entertainmentMetricsFlushTimer) {
    entertainmentMetricsFlushTimer = setInterval(() => void flushEntertainmentMetrics(), ENTERTAINMENT_METRICS_FLUSH_INTERVAL_MS)
    entertainmentMetricsFlushTimer.unref?.()
  }
}

function resolveNewRelicLicenseKey() {
  try {
    if (!getSetting('newRelicEnabled')) return null
    return decryptFlatSecret(getSetting('newRelicLicenseKey')) || process.env.NEW_RELIC_LICENSE_KEY || null
  } catch {
    return process.env.NEW_RELIC_LICENSE_KEY || null
  }
}

async function flushEntertainmentMetrics() {
  if (pendingEntertainmentCounts.size === 0) return
  const licenseKey = resolveNewRelicLicenseKey()
  const windowStart = entertainmentMetricsWindowStartedAt
  const intervalMs = Math.max(1000, Date.now() - windowStart)
  const metrics = [...pendingEntertainmentCounts.values()].map(({ name, attributes, count }) => ({
    name,
    type: 'count',
    value: count,
    attributes,
  }))
  pendingEntertainmentCounts.clear()
  entertainmentMetricsWindowStartedAt = Date.now()
  if (!licenseKey) return
  const appName = newrelic?.agent?.config.applications()[0]
  try {
    const res = await fetch('https://metric-api.newrelic.com/metric/v1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Api-Key': licenseKey },
      body: JSON.stringify([{ common: { timestamp: windowStart, 'interval.ms': intervalMs, ...(appName && { attributes: { appName } }) }, metrics }]),
    })
    if (!res.ok) {
      console.error(`[heyhue-server] New Relic Metric API rejected a batch: ${res.status} ${await res.text()}`)
    }
  } catch (err) {
    console.error('[heyhue-server] New Relic Metric API POST failed:', err.message)
  }
}

export function reportError(error, attributes) {
  newrelic?.noticeError(error, attributes)
}
