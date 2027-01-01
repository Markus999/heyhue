import dgram from 'node:dgram'
import https from 'node:https'
import net from 'node:net'
import Bottleneck from 'bottleneck'
import { getBridgeIdByIp, getSetting } from './db.js'
import { recordBridgeHealthChanged } from './newrelicIntegration.js'

const SSDP_HOST = '239.255.255.250'
const SSDP_PORT = 1900
const SSDP_REQUEST = Buffer.from(
  'M-SEARCH * HTTP/1.1\r\n' +
    `HOST: ${SSDP_HOST}:${SSDP_PORT}\r\n` +
    'MAN: "ssdp:discover"\r\n' +
    'MX: 2\r\n' +
    'ST: ssdp:all\r\n' +
    '\r\n',
)

export const insecureAgent = new https.Agent({ rejectUnauthorized: false })

export function sanitizeIp(ip) {
  return ip.trim().replace(/\/+$/, '')
}

export function isPrivateLanIpv4(ip) {
  if (net.isIPv4(ip) !== true) return false
  const [a, b] = ip.split('.').map(Number)
  if (a === 10) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  return false
}

export function discoverLocalBridges(timeoutMs = 4000) {
  return new Promise((resolve) => {
    const found = new Map()
    let sawAnyResponse = false
    const socket = dgram.createSocket('udp4')

    socket.on('message', (msg, rinfo) => {
      sawAnyResponse = true
      const text = msg.toString('utf8')
      const lower = text.toLowerCase()
      if (!lower.includes('ipbridge') && !lower.includes('hue-bridgeid')) return

      let id = '?'
      for (const line of text.split('\r\n')) {
        if (line.toLowerCase().startsWith('hue-bridgeid:')) {
          id = line.slice(line.indexOf(':') + 1).trim().toLowerCase()
        }
      }
      found.set(rinfo.address, { ip: rinfo.address, id })
    })

    socket.on('error', () => {
    })

    socket.bind(() => {
      socket.send(SSDP_REQUEST, SSDP_PORT, SSDP_HOST)
    })

    setTimeout(() => {
      socket.close()
      resolve({ bridges: [...found.values()], sawAnyResponse })
    }, timeoutMs)
  })
}

export function fetchBridgeConfig(rawIp, timeoutMs = 3000) {
  const ip = sanitizeIp(rawIp)
  return new Promise((resolve, reject) => {
    const req = https.get(
      `https://${ip}/api/0/config`,
      { agent: insecureAgent, timeout: timeoutMs },
      (res) => {
        const chunks = []
        res.on('data', (chunk) => chunks.push(chunk))
        res.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8')
          try {
            resolve(JSON.parse(body))
          } catch {
            reject(nonJsonError(res.statusCode, body))
          }
        })
      },
    )
    req.on('timeout', () => req.destroy(new Error(`Timed out reaching ${ip}`)))
    req.on('error', reject)
  })
}

export function pairWithBridge(rawIp, devicetype, timeoutMs = 10_000) {
  const ip = sanitizeIp(rawIp)
  const payload = JSON.stringify({ devicetype, generateclientkey: true })
  return new Promise((resolve, reject) => {
    const req = https.request(
      `https://${ip}/api`,
      {
        method: 'POST',
        agent: insecureAgent,
        timeout: timeoutMs,
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
      },
      (res) => {
        const chunks = []
        res.on('data', (chunk) => chunks.push(chunk))
        res.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8')
          try {
            resolve(JSON.parse(body))
          } catch {
            reject(nonJsonError(res.statusCode, body))
          }
        })
      },
    )
    req.on('timeout', () => req.destroy(new Error(`Timed out reaching ${ip}`)))
    req.on('error', reject)
    req.write(payload)
    req.end()
  })
}

function nonJsonError(status, body) {
  const snippet = body.length > 200 ? `${body.slice(0, 200)}...` : body
  const err = new Error(`Bridge returned non-JSON response (HTTP ${status}): ${snippet || '<empty body>'}`)
  err.status = status
  return err
}

function currentLimiterSettings() {
  return { maxConcurrent: getSetting('bridgeQueueMaxConcurrent'), minTime: getSetting('bridgeQueueMinTimeMs') }
}

const bridgeLimiters = new Map()
function limiterFor(ip) {
  const settings = currentLimiterSettings()
  let limiter = bridgeLimiters.get(ip)
  if (!limiter) {
    limiter = new Bottleneck(settings)
    bridgeLimiters.set(ip, limiter)
  } else {
    void limiter.updateSettings(settings)
  }
  return limiter
}

export function queueDepthFor(ip) {
  const limiter = bridgeLimiters.get(sanitizeIp(ip))
  return limiter ? limiter.queued() + limiter.running() : 0
}

const MUTATION_PRIORITY = 1
export const BACKGROUND_MUTATION_PRIORITY = 2
const READ_PRIORITY = 5
export const HEARTBEAT_PRIORITY = 0

const queueEntries = new Map()
let nextQueueEntryId = 1

export function queueSnapshotFor(rawIp) {
  const ip = sanitizeIp(rawIp)
  const entries = [...queueEntries.values()]
    .filter((e) => e.ip === ip)
    .sort((a, b) => a.enqueuedAt - b.enqueuedAt)
    .map((e) => ({
      id: e.id,
      method: e.method,
      resource: e.resource,
      priority:
        e.priority === HEARTBEAT_PRIORITY
          ? 'heartbeat'
          : e.priority === MUTATION_PRIORITY
            ? 'mutation'
            : e.priority === BACKGROUND_MUTATION_PRIORITY
              ? 'background'
              : 'read',
      status: e.status,
      waitedMs: Date.now() - e.enqueuedAt,
    }))
  return {
    ip,
    settings: currentLimiterSettings(),
    running: entries.filter((e) => e.status === 'running').length,
    queued: entries.filter((e) => e.status === 'queued').length,
    entries,
  }
}

function attemptV2Resource(ip, resource, appKey, method, payload, timeoutMs, priorityOverride) {
  const priority = priorityOverride ?? (method === 'GET' ? READ_PRIORITY : MUTATION_PRIORITY)
  const entry = { id: nextQueueEntryId++, ip, method, resource, priority, status: 'queued', enqueuedAt: Date.now() }
  queueEntries.set(entry.id, entry)
  return limiterFor(ip)
    .schedule({ priority }, () => {
      entry.status = 'running'
      return new Promise((resolve, reject) => {
        const req = https.request(
          `https://${ip}/clip/v2/resource${resource ? `/${resource}` : ''}`,
          {
            method,
            agent: insecureAgent,
            timeout: timeoutMs,
            headers: {
              'hue-application-key': appKey,
              ...(payload !== undefined
                ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
                : {}),
            },
          },
          (res) => {
            const chunks = []
            res.on('data', (chunk) => chunks.push(chunk))
            res.on('end', () => {
              const respBody = Buffer.concat(chunks).toString('utf8')
              try {
                resolve({ status: res.statusCode, body: respBody ? JSON.parse(respBody) : {} })
              } catch {
                reject(nonJsonError(res.statusCode, respBody))
              }
            })
          },
        )
        req.on('timeout', () => req.destroy(new Error(`Timed out reaching ${ip}`)))
        req.on('error', reject)
        if (payload !== undefined) req.write(payload)
        req.end()
      })
    })
    .finally(() => queueEntries.delete(entry.id))
}

const DEFAULT_V2_TIMEOUT_MS = 10_000

const FAILURE_THRESHOLD = 3
const bridgeHealth = new Map()

const recoveryListeners = new Set()

export function onBridgeRecovered(listener) {
  recoveryListeners.add(listener)
}

export function isBridgeDown(bridgeId) {
  return bridgeHealth.get(bridgeId)?.state === 'down'
}

function healthStateFor(bridgeId) {
  let health = bridgeHealth.get(bridgeId)
  if (!health) {
    health = { state: 'up', consecutiveFailures: 0, firstFailureAt: null, sinceAt: null }
    bridgeHealth.set(bridgeId, health)
  }
  return health
}

function recordBridgeSuccess(ip) {
  const bridgeId = getBridgeIdByIp(ip)
  if (!bridgeId) return
  const health = healthStateFor(bridgeId)
  health.consecutiveFailures = 0
  health.firstFailureAt = null
  if (health.state === 'down') {
    const downtimeMs = Date.now() - health.sinceAt
    health.state = 'up'
    console.log(`[bridge-health] bridge ${bridgeId} back up after ${Math.round(downtimeMs / 1000)}s`)
    recordBridgeHealthChanged(bridgeId, 'up', Date.now(), downtimeMs)
    for (const listener of recoveryListeners) listener(bridgeId)
  }
}

function recordBridgeFailure(ip) {
  const bridgeId = getBridgeIdByIp(ip)
  if (!bridgeId) return
  const health = healthStateFor(bridgeId)
  if (health.consecutiveFailures === 0) health.firstFailureAt = Date.now()
  health.consecutiveFailures++
  if (health.state === 'up' && health.consecutiveFailures >= FAILURE_THRESHOLD) {
    health.state = 'down'
    health.sinceAt = health.firstFailureAt
    console.error(`[bridge-health] bridge ${bridgeId} marked down after ${FAILURE_THRESHOLD} consecutive failures`)
    recordBridgeHealthChanged(bridgeId, 'down', health.sinceAt)
  }
}

async function fetchV2ResourceAttempt(ip, resource, appKey, method, payload, timeoutMs, priorityOverride) {
  const queueDepth = queueDepthFor(ip)
  try {
    const result = await attemptV2Resource(ip, resource, appKey, method, payload, timeoutMs, priorityOverride)
    return { ...result, queueDepth }
  } catch (err) {
    if (method !== 'GET' || !(err instanceof Error) || !err.message.startsWith('Timed out reaching')) throw err
    const result = await attemptV2Resource(ip, resource, appKey, method, payload, timeoutMs, priorityOverride)
    return { ...result, queueDepth }
  }
}

export async function fetchV2Resource(rawIp, resource, appKey, { method = 'GET', body, priority } = {}, timeoutMs = DEFAULT_V2_TIMEOUT_MS) {
  const ip = sanitizeIp(rawIp)
  const payload = body === undefined ? undefined : JSON.stringify(body)
  try {
    const result = await fetchV2ResourceAttempt(ip, resource, appKey, method, payload, timeoutMs, priority)
    if (result.status === 429 || result.status >= 500) recordBridgeFailure(ip)
    else recordBridgeSuccess(ip)
    return result
  } catch (err) {
    recordBridgeFailure(ip)
    throw err
  }
}

function attemptV1Resource(ip, username, path, method, payload, timeoutMs) {
  const priority = method === 'GET' ? READ_PRIORITY : MUTATION_PRIORITY
  const entry = { id: nextQueueEntryId++, ip, method, resource: `v1:${path}`, priority, status: 'queued', enqueuedAt: Date.now() }
  queueEntries.set(entry.id, entry)
  return limiterFor(ip)
    .schedule({ priority }, () => {
      entry.status = 'running'
      return new Promise((resolve, reject) => {
        const req = https.request(
          `https://${ip}/api/${username}${path ? `/${path}` : ''}`,
          {
            method,
            agent: insecureAgent,
            timeout: timeoutMs,
            headers:
              payload !== undefined
                ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
                : {},
          },
          (res) => {
            const chunks = []
            res.on('data', (chunk) => chunks.push(chunk))
            res.on('end', () => {
              const respBody = Buffer.concat(chunks).toString('utf8')
              try {
                resolve({ status: res.statusCode, body: respBody ? JSON.parse(respBody) : {} })
              } catch {
                reject(nonJsonError(res.statusCode, respBody))
              }
            })
          },
        )
        req.on('timeout', () => req.destroy(new Error(`Timed out reaching ${ip}`)))
        req.on('error', reject)
        if (payload !== undefined) req.write(payload)
        req.end()
      })
    })
    .finally(() => queueEntries.delete(entry.id))
}

export async function fetchV1Resource(rawIp, username, path, { method = 'GET', body } = {}, timeoutMs = DEFAULT_V2_TIMEOUT_MS) {
  const ip = sanitizeIp(rawIp)
  const payload = body === undefined ? undefined : JSON.stringify(body)
  try {
    const result = await attemptV1Resource(ip, username, path, method, payload, timeoutMs)
    if (result.status === 429 || result.status >= 500) recordBridgeFailure(ip)
    else recordBridgeSuccess(ip)
    return result
  } catch (err) {
    recordBridgeFailure(ip)
    throw err
  }
}
