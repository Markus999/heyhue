import 'dotenv/config'
import crypto from 'node:crypto'
import fs from 'node:fs'
import https from 'node:https'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { listActionModuleMetadata } from './actionModules/index.js'
import {
  FLAT_SECRET_SETTINGS_KEYS,
  encryptIncomingSecret,
  maskSettingsForResponse,
  secretFieldKeysForModule,
} from './settingsSecrets.js'
import {
  cleanupEmptyFloor,
  clearEvents,
  clearRemoteSession,
  countEvents,
  createAutomation,
  createFloor,
  createFixture,
  createHeyHueScene,
  createManualPowerEntry,
  createRoom,
  deleteAutomation,
  deleteBridgeByIp,
  deleteDevicePositions,
  deleteFixture,
  deleteManualPowerEntry,
  deleteHeyHueScene,
  deleteLightDesigns,
  deleteRoom,
  deleteSceneOverride,
  deleteStopBehavior,
  getAcknowledgedAt,
  getActiveDesignIds,
  getAllSettings,
  getAutomation,
  getBridge,
  getBridgeChangesSummary,
  getBridgeIdByIp,
  getDeviceVersionHistory,
  getFloorPositionBasis,
  getDevicePosition,
  getHeyHueScene,
  getLightDesignPlaylist,
  getSceneOverride,
  getLightDesigns,
  getRemoteSession,
  getLatestStressTestRun,
  getRoom,
  getRoomByBridgeRoomId,
  getSetting,
  getStopBehavior,
  getStressTestRun,
  listAllLightDesigns,
  listAutomations,
  listBridges,
  listDevicePositions,
  listEventResourceTypes,
  listEvents,
  listFixtures,
  listFloors,
  listHeyHueScenes,
  listManualPowerEntries,
  listRooms,
  listSceneFamilies,
  listStressTestEndpoints,
  recordBridgeCapabilityIfChanged,
  recordDeviceVersionIfChanged,
  reconcileOrphanedStressRuns,
  saveActiveDesignIds,
  saveLightDesignPlaylist,
  saveLightDesigns,
  saveStopBehavior,
  seedStressTestEndpoints,
  setAcknowledgedAt,
  setDeviceHeight,
  setDevicePosition,
  setFloorPositionBasis,
  setRemoteSession,
  setSceneOverride,
  setSetting,
  upsertSceneFamilyMember,
  updateAutomation,
  updateFixture,
  updateHeyHueScene,
  updateRoom,
  upsertBridge,
} from './db.js'
import {
  discoverLocalBridges,
  fetchBridgeConfig,
  fetchV1Resource,
  fetchV2Resource,
  insecureAgent,
  isPrivateLanIpv4,
  pairWithBridge,
  queueSnapshotFor,
  sanitizeIp,
} from './discovery.js'
import { disablePairing, enablePairing, getPairingStatus, pairingAuthMiddleware, regeneratePairingToken } from './pairingAuth.js'
import {
  claimEntertainmentGeneration,
  closeAllSessions,
  isStreaming,
  listSessions,
  listSessionTargets,
  pauseEntertainmentStream,
  recentCloseReason,
  resumeEntertainmentStream,
  setEntertainmentChannels,
  startEntertainmentStream,
  stopEntertainmentStream,
  waitForPendingClose,
} from './entertainment.js'
import {
  eventstreamStatus,
  findWebhookAutomation,
  fireWebhookAutomation,
  resumeEventstream,
  runAction,
  startAutomationEngine,
} from './automationEngine.js'
import { startTelegramBot } from './telegramBot.js'
import { getActiveStressRun, startStressRun, stopActiveStressRun } from './stressTest.js'
import { registerOverlayClient } from './overlayBroadcast.js'
import { registerEntertainmentPreviewClient, broadcastEntertainmentPreview } from './entertainmentPreviewBroadcast.js'
import { registerMusicBackgroundClient, broadcastMusicBackground } from './musicBackgroundBroadcast.js'
import {
  activateScene,
  activeSceneForTarget,
  clearOneShotScene,
  deactivateScene,
  isSceneActive,
  listActiveScenes,
  listOneShotRoomIds,
  recordOneShotScene,
  stopAllSceneTickers,
} from './sceneTicker.js'
import { isLightReleasedSince, listReleasesSince, releaseLights } from './lightRelease.js'
import {
  listDesktopAudioSyncConfigIds,
  startDesktopAudioSync,
  stopAllDesktopAudioSync,
  stopDesktopAudioSync,
} from './desktopAudioSync.js'
import { installErrorLogging } from './logger.js'
import { handleClientErrorReport } from './clientErrors.js'

installErrorLogging()

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const {
  HUE_REMOTE_CLIENT_ID,
  HUE_REMOTE_CLIENT_SECRET,
  HUE_REMOTE_REDIRECT_URI,
  FRONTEND_URL = 'http://localhost:5173',
  PORT = 8787,
} = process.env

if (!HUE_REMOTE_CLIENT_ID || !HUE_REMOTE_CLIENT_SECRET || !HUE_REMOTE_REDIRECT_URI) {
  console.warn(
    '[heyhue-server] Missing HUE_REMOTE_CLIENT_ID / HUE_REMOTE_CLIENT_SECRET / ' +
      'HUE_REMOTE_REDIRECT_URI -- copy server/.env.example to server/.env and fill them in ' +
      '(register an app at https://developers.meethue.com). The /auth/hue/* routes will fail until then.',
  )
}

if (!getSetting('newRelicLicenseKey') && process.env.NEW_RELIC_LICENSE_KEY) {
  setSetting('newRelicLicenseKey', encryptIncomingSecret(process.env.NEW_RELIC_LICENSE_KEY, ''))
  console.log('[heyhue-server] imported NEW_RELIC_LICENSE_KEY from the environment into the encrypted settings store (one-time)')
}

const HUE_AUTHORIZE_URL = 'https://api.meethue.com/v2/oauth2/authorize'
const HUE_TOKEN_URL = 'https://api.meethue.com/v2/oauth2/token'
const HUE_API_BASE = 'https://api.meethue.com'
const DEVICE_TYPE = 'heyhue#remote'

const HUE_V2_REMOTE_BASE = 'https://api.meethue.com/route/clip/v2/resource'

const HUE_EVENTSTREAM_REMOTE_URL = 'https://api.meethue.com/route/eventstream/clip/v2'

let pendingState = null
let session = null
try {
  session = getRemoteSession()
} catch (err) {
  console.error('[heyhue-server] failed to read the stored Remote-mode session, starting logged out:', err.message)
}

function saveSession(next) {
  session = next
  if (next) {
    setRemoteSession(next)
  } else {
    clearRemoteSession()
  }
}

function basicAuthHeader() {
  const creds = Buffer.from(`${HUE_REMOTE_CLIENT_ID}:${HUE_REMOTE_CLIENT_SECRET}`).toString(
    'base64',
  )
  return `Basic ${creds}`
}

async function exchangeCodeForToken(code) {
  const res = await fetch(`${HUE_TOKEN_URL}?code=${encodeURIComponent(code)}&grant_type=authorization_code`, {
    method: 'POST',
    headers: { Authorization: basicAuthHeader() },
  })
  if (!res.ok) {
    throw new Error(`Token exchange failed: ${res.status} ${await res.text()}`)
  }
  return res.json()
}

async function refreshAccessToken(refreshToken) {
  const res = await fetch(
    `${HUE_TOKEN_URL}?grant_type=refresh_token&refresh_token=${encodeURIComponent(refreshToken)}`,
    { method: 'POST', headers: { Authorization: basicAuthHeader() } },
  )
  if (!res.ok) {
    throw new Error(`Token refresh failed: ${res.status} ${await res.text()}`)
  }
  return res.json()
}

async function createRemoteUser(accessToken) {
  const res = await fetch(`${HUE_API_BASE}/bridge`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ devicetype: DEVICE_TYPE }),
  })
  const payload = await res.json()
  const entry = Array.isArray(payload) ? payload[0] : payload
  if (entry?.error) {
    throw new Error(entry.error.description || 'Failed to create remote user')
  }
  return entry.success.username
}

async function ensureFreshSession() {
  if (!session) return null
  if (Date.now() < session.expiresAt - 60_000) return session

  const tokens = await refreshAccessToken(session.refreshToken)
  session = {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token ?? session.refreshToken,
    expiresAt: Date.now() + tokens.expires_in * 1000,
    username: session.username,
  }
  saveSession(session)
  return session
}

const app = express()
app.use(express.json({ limit: '2mb' }))
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin ?? FRONTEND_URL)
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-heyhue-pairing-token, x-heyhue-release-seq')
  res.setHeader('Access-Control-Expose-Headers', 'X-Hue-Queue-Depth')
  res.setHeader('Access-Control-Max-Age', '86400')
  if (req.method === 'OPTIONS') return res.sendStatus(204)
  next()
})

function isSameSiteRequest(req) {
  const fetchSite = req.header('sec-fetch-site')
  if (fetchSite) return fetchSite !== 'cross-site'
  const origin = req.header('origin')
  if (!origin) return true
  try {
    return new URL(origin).hostname === req.hostname
  } catch {
    return false
  }
}

app.use((req, res, next) => {
  if (req.method === 'OPTIONS') return next()
  if (req.path.startsWith('/webhooks/')) return next()
  if (isSameSiteRequest(req)) return next()
  return res.status(403).json({ error: 'Cross-site request blocked' })
})

const publicDir = path.join(__dirname, 'public')
if (fs.existsSync(publicDir)) {
  app.use(express.static(publicDir))
}

app.post('/client-errors', handleClientErrorReport)

app.use(pairingAuthMiddleware)

app.get('/pairing/status', (req, res) => {
  res.json(getPairingStatus(req))
})

app.post('/pairing/enable', (req, res) => {
  res.json({ token: enablePairing() })
})

app.post('/pairing/disable', (req, res) => {
  disablePairing()
  res.json({ ok: true })
})

app.post('/pairing/regenerate', (req, res) => {
  res.json({ token: regeneratePairingToken() })
})

app.get('/discover/local', async (req, res) => {
  try {
    const { bridges: candidates, sawAnyResponse } = await discoverLocalBridges()
    const bridges = await Promise.all(
      candidates.map(async ({ ip, id }) => {
        try {
          const config = await fetchBridgeConfig(ip)
          return {
            ip,
            id: config.bridgeid ?? id,
            name: config.name ?? `Hue Bridge (${ip})`,
            modelid: config.modelid,
          }
        } catch {
          return { ip, id, name: `Hue Bridge (${ip})` }
        }
      }),
    )
    res.json({ bridges, sawAnyResponse })
  } catch (err) {
    console.error('[heyhue-server] /discover/local failed:', err)
    res.status(502).json({ error: err.message })
  }
})

app.post('/local/register', (req, res) => {
  const { ip, appKey, bridgeId, clientKey } = req.body ?? {}
  if (!ip || !bridgeId) {
    return res.status(400).json({ error: 'Missing ip or bridgeId' })
  }
  if (!isPrivateLanIpv4(sanitizeIp(ip))) {
    return res.status(400).json({ error: 'ip must be a private LAN IPv4 address' })
  }
  upsertBridge({ bridgeId, ip: sanitizeIp(ip), appKey, clientKey })
  if (!getBridge(bridgeId)?.appKey) {
    return res.status(409).json({ error: 'No appKey on file for this bridge -- re-pair it.', code: 'no_app_key' })
  }
  res.json({ ok: true })
})

app.post('/local/pair', async (req, res) => {
  const ip = req.query.ip
  const { devicetype } = req.body ?? {}
  if (!ip || !devicetype) {
    return res.status(400).json({ error: 'Missing ip query param or devicetype' })
  }
  if (!isPrivateLanIpv4(sanitizeIp(ip))) {
    return res.status(400).json({ error: 'ip must be a private LAN IPv4 address' })
  }
  try {
    res.json(await pairWithBridge(ip, devicetype))
  } catch (err) {
    console.error('[heyhue-server] POST /local/pair failed:', err)
    res.status(err.status ?? 502).json({ error: err.message })
  }
})

app.get('/local/bridge-config', async (req, res) => {
  const ip = req.query.ip
  if (!ip) return res.status(400).json({ error: 'Missing ip query param' })
  if (!isPrivateLanIpv4(sanitizeIp(ip))) {
    return res.status(400).json({ error: 'ip must be a private LAN IPv4 address' })
  }
  try {
    res.json(await fetchBridgeConfig(ip))
  } catch (err) {
    console.error('[heyhue-server] GET /local/bridge-config failed:', err)
    res.status(err.status ?? 502).json({ error: err.message })
  }
})

app.post('/local/unregister', (req, res) => {
  const { ip } = req.body ?? {}
  if (!ip) {
    return res.status(400).json({ error: 'Missing ip' })
  }
  deleteBridgeByIp(ip)
  res.json({ ok: true })
})

app.get('/bridges', (req, res) => {
  res.json({
    bridges: listBridges().map(({ bridgeId, ip, clientKey, lastSeenAt }) => ({
      bridgeId,
      ip,
      hasClientKey: Boolean(clientKey),
      lastSeenAt,
      eventstream: eventstreamStatus(bridgeId),
    })),
  })
})

app.get('/bridges/:bridgeId', (req, res) => {
  const bridge = getBridge(req.params.bridgeId)
  if (!bridge) return res.status(404).json({ error: 'No known bridge with that id.' })
  res.json(bridge)
})

app.get('/devices/:deviceId/version-history', (req, res) => {
  const { bridgeId } = req.query
  if (!bridgeId) return res.status(400).json({ error: 'Missing bridgeId query param' })
  res.json(getDeviceVersionHistory(bridgeId, req.params.deviceId))
})

app.post('/bridges/:bridgeId/reconnect', async (req, res) => {
  const { bridgeId } = req.params
  const bridge = getBridge(bridgeId)
  if (!bridge) return res.status(404).json({ error: 'No known bridge with that id.' })
  let config
  try {
    config = await fetchBridgeConfig(bridge.ip)
  } catch {
    return res.status(502).json({ error: `No answer from ${bridge.ip}. Is this machine on the same network as the bridge?` })
  }
  if (config.bridgeid?.toUpperCase() !== bridgeId.toUpperCase()) {
    return res.status(409).json({ error: `A different device answers at ${bridge.ip}. Pair the bridge again to update its address.` })
  }
  upsertBridge({ bridgeId, ip: bridge.ip })
  resumeEventstream(bridgeId)
  res.json({ ok: true })
})

app.post('/bridges/:bridgeId/check-for-changes', async (req, res) => {
  const bridge = getBridge(req.params.bridgeId)
  if (!bridge) return res.status(404).json({ error: 'Not a locally-paired bridge.' })

  try {
    const { status, body } = await fetchV2Resource(bridge.ip, 'clip', bridge.appKey)
    if (status < 400) {
      const resources = [...(body?.data?.[0]?.resources ?? [])].sort()
      const hash = crypto.createHash('sha256').update(JSON.stringify(resources)).digest('hex')
      recordBridgeCapabilityIfChanged(req.params.bridgeId, null, hash, resources)
    }
  } catch (err) {
    console.error(`[heyhue-server] check-for-changes: failed to fetch 'clip' resource:`, err.message)
  }

  res.json(getBridgeChangesSummary(req.params.bridgeId, getAcknowledgedAt(req.params.bridgeId)))
})

app.post('/bridges/:bridgeId/acknowledge-changes', (req, res) => {
  setAcknowledgedAt(req.params.bridgeId, Date.now())
  res.json({ ok: true })
})

app.get('/automations', (req, res) => {
  res.json({ automations: listAutomations() })
})

app.get('/automations/:id', (req, res) => {
  const automation = getAutomation(req.params.id)
  if (!automation) return res.status(404).json({ error: 'Automation not found' })
  res.json(automation)
})

app.get('/action-modules', (req, res) => {
  res.json({ modules: listActionModuleMetadata() })
})

app.get('/stress-test/endpoints', async (req, res) => {
  const existing = listStressTestEndpoints()
  if (existing.length > 0) return res.json({ endpoints: existing })

  const bridge = listBridges()[0]
  if (!bridge) return res.json({ endpoints: [] })
  try {
    const { status, body } = await fetchV2Resource(bridge.ip, 'clip', bridge.appKey)
    if (status < 400) {
      const resources = [...(body?.data?.[0]?.resources ?? [])].sort()
      seedStressTestEndpoints(resources)
    }
  } catch (err) {
    console.error('[heyhue-server] stress-test endpoint seeding failed:', err.message)
  }
  res.json({ endpoints: listStressTestEndpoints() })
})

app.get('/stress-test/active', (req, res) => {
  const active = getActiveStressRun()
  res.json({ active: active ? getStressTestRun(active.runId) : null })
})

app.get('/stress-test/runs/:resource', (req, res) => {
  res.json({ run: getLatestStressTestRun(req.params.resource) })
})

app.post('/stress-test/start', async (req, res) => {
  const { bridgeId, resource, startRatePerMinute, stageMinutes, maxStages } = req.body ?? {}
  if (!bridgeId || !resource || !startRatePerMinute || !stageMinutes || !maxStages) {
    return res.status(400).json({ error: 'Missing bridgeId, resource, startRatePerMinute, stageMinutes, or maxStages.' })
  }
  try {
    const runId = await startStressRun({ bridgeId, resource, startRatePerMinute, stageMinutes, maxStages })
    res.json({ runId })
  } catch (err) {
    res.status(409).json({ error: err.message })
  }
})

app.post('/stress-test/stop', (req, res) => {
  res.json({ stopped: stopActiveStressRun() })
})

function validateAutomationTrigger(trigger, excludeId) {
  if (!trigger?.type) return 'Missing trigger type'
  if (trigger.type === 'eventstream' && (!trigger.field || !trigger.operator)) {
    return 'Missing required automation fields'
  }
  if (trigger.type === 'webhook') {
    if (!trigger.slug?.trim()) return 'Webhook slug is required'
    const slugTaken = listAutomations().some(
      (a) => a.id !== excludeId && a.trigger.type === 'webhook' && a.trigger.slug === trigger.slug,
    )
    if (slugTaken) return `Webhook slug "${trigger.slug}" is already in use by another automation`
  }
  if (trigger.type === 'schedule-native' && (!Array.isArray(trigger.recurrenceDays) || trigger.recurrenceDays.length === 0)) {
    return 'Schedule requires at least one day'
  }
  if (trigger.type === 'automation-gate') {
    if (!trigger.bridgeId || !trigger.behaviorInstanceId) {
      return 'Automation gate requires a bridge and a behavior instance'
    }
    if (!trigger.innerTrigger?.type) return 'Automation gate requires an inner trigger'
  }
  return null
}

app.post('/automations', (req, res) => {
  const { name, enabled, bridgeId, trigger, action } = req.body ?? {}
  if (!name || !action?.type) {
    return res.status(400).json({ error: 'Missing required automation fields' })
  }
  const triggerError = validateAutomationTrigger(trigger)
  if (triggerError) return res.status(400).json({ error: triggerError })
  res.status(201).json(createAutomation({ name, enabled, bridgeId: bridgeId ?? null, trigger, action }))
})

app.put('/automations/:id', (req, res) => {
  const { trigger } = req.body ?? {}
  if (trigger) {
    const triggerError = validateAutomationTrigger(trigger, req.params.id)
    if (triggerError) return res.status(400).json({ error: triggerError })
  }
  const updated = updateAutomation(req.params.id, req.body ?? {})
  if (!updated) return res.status(404).json({ error: 'Automation not found' })
  res.json(updated)
})

app.delete('/automations/:id', (req, res) => {
  deleteAutomation(req.params.id)
  res.json({ ok: true })
})

function parseBasicAuth(req) {
  const header = req.header('authorization')
  if (!header?.startsWith('Basic ')) return null
  try {
    const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8')
    const separatorIndex = decoded.indexOf(':')
    if (separatorIndex === -1) return null
    return { username: decoded.slice(0, separatorIndex), password: decoded.slice(separatorIndex + 1) }
  } catch {
    return null
  }
}

app.post('/webhooks/:slug', (req, res) => {
  const automation = findWebhookAutomation(req.params.slug)
  if (!automation) return res.status(404).json({ error: 'No webhook automation with this slug' })
  const creds = parseBasicAuth(req)
  if (!creds || creds.password !== automation.trigger.secret) {
    res.setHeader('WWW-Authenticate', 'Basic realm="HeyHue webhook"')
    return res.status(401).json({ error: 'Unauthorized' })
  }
  fireWebhookAutomation(automation, req.body ?? {})
  res.json({ ok: true })
})

app.get('/rooms', (req, res) => {
  const { bridgeId, floorId } = req.query
  const resolvedFloorId = floorId === undefined ? undefined : floorId === '0' ? null : floorId
  res.json({ rooms: listRooms(bridgeId || null, resolvedFloorId) })
})

app.get('/rooms/:id', (req, res) => {
  const room = getRoom(req.params.id)
  if (!room) return res.status(404).json({ error: 'Room not found' })
  res.json(room)
})

app.post('/rooms', (req, res) => {
  const { bridgeRoomId, bridgeId, floorId, name, lengthM, widthM, heightM } = req.body ?? {}
  if (!name || !(lengthM > 0) || !(widthM > 0)) {
    return res.status(400).json({ error: 'Missing/invalid name, lengthM or widthM' })
  }
  if (heightM !== undefined && heightM !== null && !(heightM > 0)) {
    return res.status(400).json({ error: 'Invalid heightM' })
  }
  if (bridgeRoomId && getRoomByBridgeRoomId(bridgeRoomId)) {
    return res.status(409).json({ error: 'That room has already been added to the canvas.' })
  }
  res.status(201).json(
    createRoom({
      bridgeRoomId: bridgeRoomId || null,
      bridgeId: bridgeId || null,
      floorId: floorId || null,
      name,
      lengthM,
      widthM,
      heightM: heightM ?? null,
    }),
  )
})

app.put('/rooms/:id', (req, res) => {
  const { bridgeRoomId } = req.body ?? {}
  if (bridgeRoomId) {
    const owner = getRoomByBridgeRoomId(bridgeRoomId)
    if (owner && owner.id !== req.params.id) {
      return res.status(409).json({ error: 'That room has already been added to the canvas.' })
    }
  }
  const updated = updateRoom(req.params.id, req.body ?? {})
  if (!updated) return res.status(404).json({ error: 'Room not found' })
  res.json(updated)
})

app.delete('/rooms/:id', (req, res) => {
  const room = getRoom(req.params.id)
  deleteRoom(req.params.id)
  const deviceIds = Array.isArray(req.body?.deviceIds) ? req.body.deviceIds : []
  if (deviceIds.length > 0) deleteDevicePositions(deviceIds)
  if (room?.bridgeId && room.floorId) cleanupEmptyFloor(room.bridgeId, room.floorId)
  res.json({ ok: true })
})

app.get('/floors', (req, res) => {
  res.json({ floors: listFloors(req.query.bridgeId) })
})

app.post('/floors', (req, res) => {
  const { bridgeId, direction } = req.body ?? {}
  if (!bridgeId || (direction !== 'above' && direction !== 'below')) {
    return res.status(400).json({ error: "Missing bridgeId, or direction must be 'above' or 'below'" })
  }
  res.status(201).json(createFloor(bridgeId, direction))
})

app.get('/floors/:floorNumber/position-basis', (req, res) => {
  const { bridgeId } = req.query
  if (!bridgeId) return res.status(400).json({ error: 'Missing bridgeId query param' })
  res.json(getFloorPositionBasis(bridgeId, Number(req.params.floorNumber)))
})

app.put('/floors/:floorNumber/position-basis', (req, res) => {
  const { bridgeId, width, height } = req.body ?? {}
  if (!bridgeId || typeof width !== 'number' || typeof height !== 'number') {
    return res.status(400).json({ error: 'Missing bridgeId, width, or height' })
  }
  setFloorPositionBasis(bridgeId, Number(req.params.floorNumber), width, height)
  res.json({ ok: true })
})

app.get('/device-positions', (req, res) => {
  res.json({ positions: listDevicePositions() })
})

app.get('/device-positions/:deviceId', (req, res) => {
  const position = getDevicePosition(req.params.deviceId)
  if (!position) return res.status(404).json({ error: 'No stored position for that device' })
  res.json(position)
})

app.put('/device-positions/:deviceId', (req, res) => {
  const { x, y } = req.body ?? {}
  if (!(x >= 0 && x <= 1) || !(y >= 0 && y <= 1)) {
    return res.status(400).json({ error: 'x/y must each be a number between 0 and 1' })
  }
  setDevicePosition(req.params.deviceId, x, y)
  res.json({ ok: true })
})

app.put('/device-positions/:deviceId/z', (req, res) => {
  const { z } = req.body ?? {}
  if (typeof z !== 'number' || !(z >= 0)) {
    return res.status(400).json({ error: 'z must be a number >= 0' })
  }
  setDeviceHeight(req.params.deviceId, z)
  res.json({ ok: true })
})

app.delete('/device-positions/:deviceId', (req, res) => {
  deleteDevicePositions([req.params.deviceId])
  res.json({ ok: true })
})

app.get('/fixtures', (req, res) => {
  res.json({ fixtures: listFixtures(req.query.roomId || undefined) })
})

app.post('/fixtures', (req, res) => {
  const { roomId, name, memberDeviceIds } = req.body ?? {}
  if (!roomId || !name || !Array.isArray(memberDeviceIds) || memberDeviceIds.length < 1) {
    return res.status(400).json({ error: 'Missing roomId/name, or memberDeviceIds needs at least 1 device' })
  }
  res.status(201).json(createFixture({ roomId, name, memberDeviceIds }))
})

app.put('/fixtures/:id', (req, res) => {
  const { name, memberDeviceIds } = req.body ?? {}
  if (memberDeviceIds !== undefined && (!Array.isArray(memberDeviceIds) || memberDeviceIds.length < 1)) {
    return res.status(400).json({ error: 'memberDeviceIds needs at least 1 device' })
  }
  const updated = updateFixture(req.params.id, { name, memberDeviceIds })
  if (!updated) return res.status(404).json({ error: 'Fixture not found' })
  res.json(updated)
})

app.delete('/fixtures/:id', (req, res) => {
  deleteFixture(req.params.id)
  res.json({ ok: true })
})

app.get('/manual-power-entries', (req, res) => {
  res.json({ entries: listManualPowerEntries() })
})

app.post('/manual-power-entries', (req, res) => {
  const { name, watts } = req.body ?? {}
  if (!name || typeof watts !== 'number' || !(watts >= 0)) {
    return res.status(400).json({ error: 'Missing name, or watts needs to be a number >= 0' })
  }
  res.status(201).json(createManualPowerEntry({ name, watts }))
})

app.delete('/manual-power-entries/:id', (req, res) => {
  deleteManualPowerEntry(req.params.id)
  res.json({ ok: true })
})

app.get('/settings', (req, res) => {
  res.json(maskSettingsForResponse(getAllSettings()))
})

app.put('/settings', (req, res) => {
  for (const [key, value] of Object.entries(req.body ?? {})) {
    if (key === 'pairingRequired' || key === 'pairingTokenEncrypted') continue
    if (FLAT_SECRET_SETTINGS_KEYS.has(key)) {
      setSetting(key, encryptIncomingSecret(value, getSetting(key)))
      continue
    }
    if (key === 'actionModuleServiceConfig' && value && typeof value === 'object') {
      const existing = getSetting('actionModuleServiceConfig') ?? {}
      const merged = {}
      for (const [moduleId, moduleConfig] of Object.entries(value)) {
        const secretKeys = secretFieldKeysForModule(moduleId)
        const existingModuleConfig = existing[moduleId] ?? {}
        const mergedModuleConfig = { ...moduleConfig }
        for (const fieldKey of secretKeys) {
          mergedModuleConfig[fieldKey] = encryptIncomingSecret(moduleConfig[fieldKey], existingModuleConfig[fieldKey])
        }
        merged[moduleId] = mergedModuleConfig
      }
      setSetting(key, merged)
      continue
    }
    setSetting(key, value)
  }
  res.json(maskSettingsForResponse(getAllSettings()))
})

app.get('/light-designs', (req, res) => {
  res.json(listAllLightDesigns())
})

app.get('/light-designs/:configId', (req, res) => {
  res.json(getLightDesigns(req.params.configId))
})

app.put('/light-designs/:configId', (req, res) => {
  if (!Array.isArray(req.body)) return res.status(400).json({ error: 'Body must be an array of designs' })
  saveLightDesigns(req.params.configId, req.body)
  res.json({ ok: true })
})

app.delete('/light-designs/:configId', (req, res) => {
  deleteLightDesigns(req.params.configId)
  res.json({ ok: true })
})

app.get('/light-designs/:configId/active', (req, res) => {
  res.json(getActiveDesignIds(req.params.configId))
})

app.put('/light-designs/:configId/active', (req, res) => {
  if (!Array.isArray(req.body)) return res.status(400).json({ error: 'Body must be an array of design ids' })
  saveActiveDesignIds(req.params.configId, req.body)
  res.json({ ok: true })
})

app.get('/light-designs/:configId/playlist', (req, res) => {
  res.json(getLightDesignPlaylist(req.params.configId))
})

app.put('/light-designs/:configId/playlist', (req, res) => {
  saveLightDesignPlaylist(req.params.configId, req.body)
  res.json({ ok: true })
})

app.get('/scene-families', (req, res) => {
  res.json(listSceneFamilies())
})

app.post('/scene-families/reconcile', (req, res) => {
  const scenes = req.body?.scenes
  if (!Array.isArray(scenes)) return res.status(400).json({ error: 'Body must be { scenes: [{id, name}] }' })
  for (const scene of scenes) {
    if (!scene?.id || !scene?.name) continue
    upsertSceneFamilyMember(scene.name, scene.id)
  }
  res.json(listSceneFamilies())
})

app.get('/heyhue-scenes', (req, res) => {
  res.json(listHeyHueScenes())
})

app.get('/heyhue-scenes/active-all', (req, res) => {
  res.json({
    active: listActiveScenes().map(({ sceneId, roomId }) => ({ sceneId, targetId: roomId })),
    oneShotTargetIds: listOneShotRoomIds(),
  })
})

app.post('/heyhue-scenes/clear-one-shot', (req, res) => {
  const targetIds = req.body?.targetIds
  if (!Array.isArray(targetIds)) return res.status(400).json({ error: 'targetIds must be an array' })
  for (const id of targetIds) if (typeof id === 'string') clearOneShotScene(id)
  res.sendStatus(204)
})

app.get('/heyhue-scenes/:id', (req, res) => {
  const scene = getHeyHueScene(req.params.id)
  if (!scene) return res.status(404).json({ error: 'Not found' })
  res.json(scene)
})

app.post('/heyhue-scenes', (req, res) => {
  const { name, content } = req.body ?? {}
  if (!name?.trim()) return res.status(400).json({ error: 'name is required' })
  res.json(createHeyHueScene({ name: name.trim(), content }))
})

app.put('/heyhue-scenes/:id', (req, res) => {
  const scene = updateHeyHueScene(req.params.id, req.body ?? {})
  if (!scene) return res.status(404).json({ error: 'Not found' })
  res.json(scene)
})

app.delete('/heyhue-scenes/:id', (req, res) => {
  deleteHeyHueScene(req.params.id)
  res.json({ ok: true })
})

app.get('/heyhue-scenes/:sceneId/overrides/:roomId', (req, res) => {
  res.json({ overrides: getSceneOverride(req.params.sceneId, req.params.roomId) ?? {} })
})

app.put('/heyhue-scenes/:sceneId/overrides/:roomId', (req, res) => {
  setSceneOverride(req.params.sceneId, req.params.roomId, req.body?.overrides ?? {})
  res.json({ ok: true })
})

app.delete('/heyhue-scenes/:sceneId/overrides/:roomId', (req, res) => {
  deleteSceneOverride(req.params.sceneId, req.params.roomId)
  res.json({ ok: true })
})

app.post('/heyhue-scenes/:sceneId/activate/:roomId', async (req, res) => {
  const { bridgeId, targetType } = req.body ?? {}
  if (!bridgeId) return res.status(400).json({ error: 'bridgeId is required' })
  if (!getBridge(bridgeId)) return res.status(404).json({ error: 'Unknown bridge' })
  if (targetType !== undefined && targetType !== 'room' && targetType !== 'zone') {
    return res.status(400).json({ error: "targetType must be 'room' or 'zone'" })
  }
  const result = await activateScene(req.params.sceneId, req.params.roomId, bridgeId, targetType)
  res.json(result)
})

app.post('/heyhue-scenes/:sceneId/deactivate/:roomId', async (req, res) => {
  await deactivateScene(req.params.sceneId, req.params.roomId)
  res.json({ ok: true })
})

app.post('/heyhue-scenes/:sceneId/applied/:roomId', (req, res) => {
  recordOneShotScene(req.params.roomId, req.params.sceneId)
  res.sendStatus(204)
})

app.get('/heyhue-scenes/:sceneId/active/:roomId', (req, res) => {
  res.json({ active: isSceneActive(req.params.sceneId, req.params.roomId) })
})

app.get('/heyhue-scenes/:sceneId/active-targets', (req, res) => {
  const targets = listActiveScenes()
    .filter((loop) => loop.sceneId === req.params.sceneId)
    .map(({ roomId, targetType }) => ({ targetId: roomId, targetType }))
  res.json({ targets })
})

app.get('/heyhue-scenes/active-for-room/:roomId', (req, res) => {
  res.json(activeSceneForTarget(req.params.roomId))
})

app.get('/events', (req, res) => {
  const { since, until, resourceType, bridgeId, search, sortKey, sortDir, limit, offset } = req.query
  const filters = {
    since: since !== undefined ? Number(since) : undefined,
    until: until !== undefined ? Number(until) : undefined,
    resourceType: resourceType || undefined,
    bridgeId: bridgeId || undefined,
    search: search || undefined,
  }
  res.json({
    events: listEvents({
      ...filters,
      sortKey: sortKey || undefined,
      sortDir: sortDir || undefined,
      limit: limit !== undefined ? Number(limit) : undefined,
      offset: offset !== undefined ? Number(offset) : undefined,
    }),
    total: countEvents(),
    filteredTotal: countEvents(filters),
    resourceTypes: listEventResourceTypes(),
  })
})

app.get('/events/resource-types', (req, res) => {
  res.json({ resourceTypes: listEventResourceTypes() })
})

app.delete('/events', (req, res) => {
  clearEvents()
  res.json({ ok: true })
})

app.post('/automations/:id/test', async (req, res) => {
  const automation = getAutomation(req.params.id)
  if (!automation) return res.status(404).json({ error: 'Automation not found' })
  try {
    const bridgeId = automation.bridgeId ?? listBridges()[0]?.bridgeId
    await runAction(automation.action, {
      automationId: automation.id,
      automationName: automation.name,
      item: req.body?.sampleEvent ?? null,
      bridgeId,
    })
    res.json({ ok: true })
  } catch (err) {
    res.status(502).json({ error: err.message })
  }
})

app.get('/auth/hue/login', (req, res) => {
  pendingState = crypto.randomBytes(16).toString('hex')
  const url = new URL(HUE_AUTHORIZE_URL)
  url.searchParams.set('client_id', HUE_REMOTE_CLIENT_ID)
  url.searchParams.set('redirect_uri', HUE_REMOTE_REDIRECT_URI)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('state', pendingState)
  res.redirect(url.toString())
})

app.get('/auth/hue/callback', async (req, res) => {
  const { code, state } = req.query

  if (!state || state !== pendingState) {
    return res.status(400).send('Invalid or expired state parameter -- restart the login flow.')
  }
  pendingState = null

  try {
    const tokens = await exchangeCodeForToken(code)
    const accessToken = tokens.access_token
    const username = await createRemoteUser(accessToken)

    session = {
      accessToken,
      refreshToken: tokens.refresh_token,
      expiresAt: Date.now() + tokens.expires_in * 1000,
      username,
    }
    saveSession(session)

    res.redirect(`${FRONTEND_URL}/?remote=connected`)
  } catch (err) {
    console.error('[heyhue-server] OAuth callback failed:', err)
    res.status(502).send(`Remote pairing failed: ${err.message}`)
  }
})

app.get('/auth/hue/status', (req, res) => {
  res.json(session ? { connected: true, username: session.username } : { connected: false })
})

app.post('/auth/hue/logout', (req, res) => {
  session = null
  saveSession(null)
  res.json({ connected: false })
})

app.get('/remote/state', async (req, res) => {
  try {
    const current = await ensureFreshSession()
    if (!current) {
      return res.status(401).json({ error: 'Not connected to a remote bridge.' })
    }

    const bridgeRes = await fetch(`${HUE_API_BASE}/bridge/${current.username}`, {
      headers: { Authorization: `Bearer ${current.accessToken}` },
    })
    if (!bridgeRes.ok) {
      return res
        .status(502)
        .json({ error: `Bridge responded ${bridgeRes.status} ${bridgeRes.statusText}` })
    }
    res.json(await bridgeRes.json())
  } catch (err) {
    console.error('[heyhue-server] /remote/state failed:', err)
    res.status(502).json({ error: err.message })
  }
})

async function putRemote(res, pathSuffix, body) {
  try {
    const current = await ensureFreshSession()
    if (!current) {
      return res.status(401).json({ error: 'Not connected to a remote bridge.' })
    }

    const bridgeRes = await fetch(`${HUE_API_BASE}/bridge/${current.username}${pathSuffix}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${current.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const payload = await bridgeRes.json().catch(() => [])
    const errorEntry = Array.isArray(payload) ? payload.find((entry) => entry?.error) : null
    if (!bridgeRes.ok || errorEntry) {
      return res.status(502).json({
        error: errorEntry?.error?.description ?? `Bridge responded ${bridgeRes.status}`,
      })
    }
    res.json({ ok: true })
  } catch (err) {
    console.error(`[heyhue-server] PUT ${pathSuffix} failed:`, err)
    res.status(502).json({ error: err.message })
  }
}

app.put('/remote/lights/:id/state', (req, res) => {
  putRemote(res, `/lights/${req.params.id}/state`, req.body)
})

app.put('/remote/groups/:id/action', (req, res) => {
  putRemote(res, `/groups/${req.params.id}/action`, req.body)
})

app.put('/remote/lights/:id', (req, res) => {
  putRemote(res, `/lights/${req.params.id}`, req.body)
})

app.put('/remote/groups/:id', (req, res) => {
  putRemote(res, `/groups/${req.params.id}`, req.body)
})

app.put('/remote/scenes/:id', (req, res) => {
  putRemote(res, `/scenes/${req.params.id}`, req.body)
})

app.put('/remote/sensors/:id', (req, res) => {
  putRemote(res, `/sensors/${req.params.id}`, req.body)
})

app.put('/remote/sensors/:id/config', (req, res) => {
  putRemote(res, `/sensors/${req.params.id}/config`, req.body)
})

app.delete('/remote/groups/:id', async (req, res) => {
  try {
    const current = await ensureFreshSession()
    if (!current) {
      return res.status(401).json({ error: 'Not connected to a remote bridge.' })
    }

    const bridgeRes = await fetch(
      `${HUE_API_BASE}/bridge/${current.username}/groups/${req.params.id}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${current.accessToken}` } },
    )
    const payload = await bridgeRes.json().catch(() => [])
    const errorEntry = Array.isArray(payload) ? payload.find((entry) => entry?.error) : null
    if (!bridgeRes.ok || errorEntry) {
      return res.status(502).json({
        error: errorEntry?.error?.description ?? `Bridge responded ${bridgeRes.status}`,
      })
    }
    res.json({ ok: true })
  } catch (err) {
    console.error('[heyhue-server] DELETE /remote/groups failed:', err)
    res.status(502).json({ error: err.message })
  }
})

app.post('/remote/groups', async (req, res) => {
  try {
    const current = await ensureFreshSession()
    if (!current) {
      return res.status(401).json({ error: 'Not connected to a remote bridge.' })
    }

    const { name, lights, type, class: groupClass } = req.body ?? {}
    const bridgeRes = await fetch(`${HUE_API_BASE}/bridge/${current.username}/groups`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${current.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name, lights, type, ...(groupClass !== undefined ? { class: groupClass } : {}) }),
    })
    const payload = await bridgeRes.json().catch(() => [])
    const errorEntry = Array.isArray(payload) ? payload.find((entry) => entry?.error) : null
    if (!bridgeRes.ok || errorEntry) {
      return res.status(502).json({
        error: errorEntry?.error?.description ?? `Bridge responded ${bridgeRes.status}`,
      })
    }
    const successEntry = Array.isArray(payload) ? payload.find((entry) => entry?.success) : null
    res.json({ id: successEntry?.success?.id })
  } catch (err) {
    console.error('[heyhue-server] POST /remote/groups failed:', err)
    res.status(502).json({ error: err.message })
  }
})

app.post('/remote/lights', async (req, res) => {
  try {
    const current = await ensureFreshSession()
    if (!current) {
      return res.status(401).json({ error: 'Not connected to a remote bridge.' })
    }

    const { deviceIds } = req.body ?? {}
    const bridgeRes = await fetch(`${HUE_API_BASE}/bridge/${current.username}/lights`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${current.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(deviceIds?.length ? { deviceid: deviceIds } : {}),
    })
    const payload = await bridgeRes.json().catch(() => [])
    const errorEntry = Array.isArray(payload) ? payload.find((entry) => entry?.error) : null
    if (!bridgeRes.ok || errorEntry) {
      return res.status(502).json({
        error: errorEntry?.error?.description ?? `Bridge responded ${bridgeRes.status}`,
      })
    }
    res.json({ ok: true })
  } catch (err) {
    console.error('[heyhue-server] POST /remote/lights failed:', err)
    res.status(502).json({ error: err.message })
  }
})

app.get('/remote/lights/new', async (req, res) => {
  try {
    const current = await ensureFreshSession()
    if (!current) {
      return res.status(401).json({ error: 'Not connected to a remote bridge.' })
    }

    const bridgeRes = await fetch(`${HUE_API_BASE}/bridge/${current.username}/lights/new`, {
      headers: { Authorization: `Bearer ${current.accessToken}` },
    })
    if (!bridgeRes.ok) {
      return res
        .status(502)
        .json({ error: `Bridge responded ${bridgeRes.status} ${bridgeRes.statusText}` })
    }
    res.json(await bridgeRes.json())
  } catch (err) {
    console.error('[heyhue-server] /remote/lights/new failed:', err)
    res.status(502).json({ error: err.message })
  }
})

app.post('/remote/sensors', async (req, res) => {
  try {
    const current = await ensureFreshSession()
    if (!current) {
      return res.status(401).json({ error: 'Not connected to a remote bridge.' })
    }

    const bridgeRes = await fetch(`${HUE_API_BASE}/bridge/${current.username}/sensors`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${current.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    })
    const payload = await bridgeRes.json().catch(() => [])
    const errorEntry = Array.isArray(payload) ? payload.find((entry) => entry?.error) : null
    if (!bridgeRes.ok || errorEntry) {
      return res.status(502).json({
        error: errorEntry?.error?.description ?? `Bridge responded ${bridgeRes.status}`,
      })
    }
    res.json({ ok: true })
  } catch (err) {
    console.error('[heyhue-server] POST /remote/sensors failed:', err)
    res.status(502).json({ error: err.message })
  }
})

app.get('/remote/sensors/new', async (req, res) => {
  try {
    const current = await ensureFreshSession()
    if (!current) {
      return res.status(401).json({ error: 'Not connected to a remote bridge.' })
    }

    const bridgeRes = await fetch(`${HUE_API_BASE}/bridge/${current.username}/sensors/new`, {
      headers: { Authorization: `Bearer ${current.accessToken}` },
    })
    if (!bridgeRes.ok) {
      return res
        .status(502)
        .json({ error: `Bridge responded ${bridgeRes.status} ${bridgeRes.statusText}` })
    }
    res.json(await bridgeRes.json())
  } catch (err) {
    console.error('[heyhue-server] /remote/sensors/new failed:', err)
    res.status(502).json({ error: err.message })
  }
})

app.get('/remote/eventstream', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  })
  res.write(': connected\n\n')

  let closed = false
  let retryTimer = null
  let abortController = null

  const connect = async () => {
    if (closed) return

    let current
    try {
      current = await ensureFreshSession()
    } catch (err) {
      console.error('[heyhue-server] /remote/eventstream session refresh failed:', err.message)
      if (!closed) retryTimer = setTimeout(connect, 5000)
      return
    }
    if (!current) {
      res.write(': not connected to a remote bridge\n\n')
      return
    }

    abortController = new AbortController()
    try {
      const upstreamRes = await fetch(HUE_EVENTSTREAM_REMOTE_URL, {
        headers: {
          Authorization: `Bearer ${current.accessToken}`,
          'hue-application-key': current.username,
          Accept: 'text/event-stream',
        },
        signal: abortController.signal,
      })
      if (upstreamRes.status === 404) {
        res.write('event: unsupported\ndata: Hue\'s remote/cloud API does not proxy the CLIP v2 eventstream endpoint (confirmed 404) -- this only works in Local mode.\n\n')
        return
      }
      if (!upstreamRes.ok || !upstreamRes.body) {
        res.write(`: upstream responded ${upstreamRes.status}, retrying\n\n`)
        if (!closed) retryTimer = setTimeout(connect, 3000)
        return
      }
      for await (const chunk of upstreamRes.body) {
        if (closed) return
        res.write(chunk)
      }
      if (!closed) retryTimer = setTimeout(connect, 2000)
    } catch (err) {
      if (!closed) {
        console.error('[heyhue-server] /remote/eventstream upstream error:', err.message)
        retryTimer = setTimeout(connect, 3000)
      }
    }
  }

  connect()

  req.on('close', () => {
    closed = true
    if (retryTimer) clearTimeout(retryTimer)
    abortController?.abort()
  })
})

app.get('/local/automation-overlay-stream', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  })
  res.write('\n')
  const unregister = registerOverlayClient(res)
  req.on('close', unregister)
})

app.get('/local/entertainment-preview-stream', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  })
  res.write('\n')
  const unregister = registerEntertainmentPreviewClient(res)
  req.on('close', unregister)
})

app.get('/local/music-background-stream', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  })
  res.write('\n')
  const unregister = registerMusicBackgroundClient(res)
  req.on('close', unregister)
})

app.get('/local/eventstream', (req, res) => {
  const ip = req.query.ip
  const appKey = ip ? resolveAppKey(ip) : null
  if (!ip || !appKey) {
    return res.status(400).json({ error: 'Missing ip query param, or no appKey on file for this bridge -- re-pair it.' })
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  })
  res.write(': connected\n\n')

  let closed = false
  let upstreamReq = null
  let retryTimer = null

  const connect = () => {
    if (closed) return
    upstreamReq = https.request(
      `https://${ip}/eventstream/clip/v2`,
      { method: 'GET', agent: insecureAgent, headers: { 'hue-application-key': appKey, Accept: 'text/event-stream' } },
      (upstreamRes) => {
        if (upstreamRes.statusCode !== 200) {
          res.write(`: upstream responded ${upstreamRes.statusCode}, retrying\n\n`)
          upstreamRes.resume()
          retryTimer = setTimeout(connect, 3000)
          return
        }
        upstreamRes.on('data', (chunk) => {
          if (!closed) res.write(chunk)
        })
        upstreamRes.on('end', () => {
          if (!closed) retryTimer = setTimeout(connect, 2000)
        })
        upstreamRes.on('error', () => {
          if (!closed) retryTimer = setTimeout(connect, 2000)
        })
      },
    )
    upstreamReq.on('error', (err) => {
      if (closed) return
      console.error('[heyhue-server] /local/eventstream upstream error:', err.message)
      retryTimer = setTimeout(connect, 3000)
    })
    upstreamReq.end()
  }

  connect()

  req.on('close', () => {
    closed = true
    if (retryTimer) clearTimeout(retryTimer)
    upstreamReq?.destroy()
  })
})

function resolveAppKey(ip) {
  const bridgeId = getBridgeIdByIp(ip)
  return bridgeId ? (getBridge(bridgeId)?.appKey ?? null) : null
}

function recordDeviceVersionsFromBody(bridgeId, body) {
  for (const entry of body?.data ?? []) {
    const version = entry?.product_data?.software_version
    if (!version) continue
    recordDeviceVersionIfChanged(bridgeId, entry.id, entry.metadata?.name ?? null, entry.product_data?.model_id ?? null, version)
  }
}

const REJECTED_MUTATION_LOG_INTERVAL_MS = 60_000
const rejectedMutationLog = new Map()

function logRejectedMutation(mode, req, resourcePath, status, body) {
  if (req.method === 'GET' || !isRejection(status, body)) return
  if (req.headers['x-heyhue-release-seq'] !== undefined) return
  const firstError = String(body?.errors?.[0]?.description ?? body?.error ?? '').slice(0, 200)
  const repeats = throttleRejectionLog(`${mode} ${req.method} ${req.params.resource} ${status} ${firstError}`)
  if (repeats === null) return
  const repeated = repeats > 0 ? ` (repeated ${repeats}x since last logged)` : ''
  const shortBody = JSON.stringify(body?.errors?.length ? body.errors : body)?.slice(0, 500)
  console.error(`[heyhue-server] ${mode} ${req.method} clip/v2/${resourcePath} -> ${status}: ${shortBody}${repeated}`)
}

function isRejection(status, body) {
  return status >= 400 || (Array.isArray(body?.errors) && body.errors.length > 0)
}

function throttleRejectionLog(key) {
  const now = Date.now()
  if (rejectedMutationLog.size > 500) flushStaleRejections(now)
  const previous = rejectedMutationLog.get(key)
  if (previous && now - previous.loggedAt < REJECTED_MUTATION_LOG_INTERVAL_MS) {
    previous.repeats++
    return null
  }
  rejectedMutationLog.set(key, { loggedAt: now, repeats: 0 })
  return previous?.repeats ?? 0
}

function flushStaleRejections(now = Date.now()) {
  for (const [key, entry] of rejectedMutationLog) {
    if (now - entry.loggedAt < REJECTED_MUTATION_LOG_INTERVAL_MS) continue
    if (entry.repeats > 0) console.error(`[heyhue-server] rejected ${key} (previous: repeated ${entry.repeats}x)`)
    rejectedMutationLog.delete(key)
  }
}

setInterval(flushStaleRejections, REJECTED_MUTATION_LOG_INTERVAL_MS).unref()

function isStaleDriverLightWrite(req) {
  const header = req.headers['x-heyhue-release-seq']
  if (header === undefined || req.method === 'GET' || req.params.resource !== 'light' || !req.params.id) return false
  const seq = Number(header)
  return Number.isFinite(seq) && seq > 0 && isLightReleasedSince(req.params.id, seq)
}

async function proxyV2Resource(req, res) {
  const ip = req.query.ip
  const appKey = ip ? resolveAppKey(ip) : null
  if (!ip || !appKey) {
    return res.status(400).json({ error: 'Missing ip query param, or no appKey on file for this bridge -- re-pair it.' })
  }

  const resourcePath = req.params.id ? `${req.params.resource}/${req.params.id}` : req.params.resource
  if (isStaleDriverLightWrite(req)) {
    return res.status(409).json({ error: 'This light was handed to a newer action', reason: 'released' })
  }
  try {
    const { status, body, queueDepth } = await fetchV2Resource(ip, resourcePath, appKey, {
      method: req.method,
      body: req.method === 'PUT' || req.method === 'POST' ? req.body : undefined,
    })
    logRejectedMutation('local', req, resourcePath, status, body)
    if (req.method === 'GET' && req.params.resource === 'device' && status < 400) {
      const bridgeId = getBridgeIdByIp(ip)
      if (bridgeId) recordDeviceVersionsFromBody(bridgeId, body)
    }
    res.setHeader('X-Hue-Queue-Depth', String(queueDepth))
    res.status(status).json(body)
  } catch (err) {
    console.error(`[heyhue-server] ${req.method} /local/clip-v2/${resourcePath} failed:`, err)
    res.status(err.status ?? 502).json({ error: err.message })
  }
}

app.get('/local/clip-v2/:resource', proxyV2Resource)
app.post('/local/clip-v2/:resource', proxyV2Resource)
app.get('/local/clip-v2/:resource/:id', proxyV2Resource)
app.put('/local/clip-v2/:resource/:id', proxyV2Resource)
app.delete('/local/clip-v2/:resource/:id', proxyV2Resource)

app.get('/local/clip-v2-resource', async (req, res) => {
  const ip = req.query.ip
  const appKey = ip ? resolveAppKey(ip) : null
  if (!ip || !appKey) {
    return res.status(400).json({ error: 'Missing ip query param, or no appKey on file for this bridge -- re-pair it.' })
  }
  try {
    const { status, body, queueDepth } = await fetchV2Resource(ip, '', appKey)
    res.setHeader('X-Hue-Queue-Depth', String(queueDepth))
    res.status(status).json(body)
  } catch (err) {
    console.error('[heyhue-server] GET /local/clip-v2-resource failed:', err)
    res.status(err.status ?? 502).json({ error: err.message })
  }
})

app.all('/local/v1*', async (req, res) => {
  const ip = req.query.ip
  const username = ip ? resolveAppKey(ip) : null
  if (!ip || !username) {
    return res.status(400).json({ error: 'Missing ip query param, or no appKey on file for this bridge -- re-pair it.' })
  }
  const path = (req.params[0] || '').replace(/^\//, '')
  try {
    const { status, body } = await fetchV1Resource(ip, username, path, {
      method: req.method,
      body: req.method === 'PUT' || req.method === 'POST' || req.method === 'DELETE' ? req.body : undefined,
    })
    res.status(status).json(body)
  } catch (err) {
    console.error(`[heyhue-server] ${req.method} /local/v1/${path} failed:`, err)
    res.status(err.status ?? 502).json({ error: err.message })
  }
})

app.get('/local/queue', (req, res) => {
  const ip = req.query.ip
  if (!ip) return res.status(400).json({ error: 'Missing ip query param' })
  res.json(queueSnapshotFor(ip))
})

app.post('/lights/release', async (req, res) => {
  const ip = req.query.ip
  const bridgeId = ip ? getBridgeIdByIp(ip) : null
  const bridge = bridgeId ? getBridge(bridgeId) : null
  if (!bridge) {
    return res.status(400).json({ error: 'Missing ip query param, or no appKey on file for this bridge -- re-pair it.' })
  }
  const { lightIds, targetId, mode = 'full' } = req.body ?? {}
  if (!Array.isArray(lightIds) || lightIds.length === 0 || !lightIds.every((id) => typeof id === 'string')) {
    return res.status(400).json({ error: 'lightIds must be a non-empty array of light ids' })
  }
  if (mode !== 'full' && mode !== 'tickersOnly') {
    return res.status(400).json({ error: "mode must be 'full' or 'tickersOnly'" })
  }
  try {
    res.json(await releaseLights(bridge, lightIds, { targetId: typeof targetId === 'string' ? targetId : undefined, mode }))
  } catch (err) {
    console.error('[heyhue-server] POST /lights/release failed:', err)
    res.status(500).json({ error: err.message })
  }
})

app.get('/entertainment/releases', (req, res) => {
  res.json(listReleasesSince(req.query.since))
})

async function streamAreaLightIds(bridge, configId, lightIds) {
  if (Array.isArray(lightIds) && lightIds.length > 0 && lightIds.every((id) => typeof id === 'string')) return lightIds
  try {
    const { status, body } = await fetchV2Resource(bridge.ip, `entertainment_configuration/${configId}`, bridge.appKey)
    if (status >= 400) throw new Error(`bridge responded ${status}`)
    return (body.data?.[0]?.light_services ?? []).map((s) => s.rid)
  } catch (err) {
    console.warn(`[heyhue-server] couldn't list the lights of area ${configId} before streaming:`, err.message)
    return []
  }
}

async function takeStreamLightsFromTickers(bridge, configId, lightIds) {
  const areaLightIds = await streamAreaLightIds(bridge, configId, lightIds)
  const hadSession = listSessionTargets().some((s) => s.configId === configId)
  let stoppedAnyTicker = false
  if (areaLightIds.length > 0) {
    const { failures, warnings, touchedTickers } = await releaseLights(bridge, areaLightIds, { mode: 'tickersOnly' })
    if (warnings.length > 0) console.warn('[heyhue-server] starting stream despite:', warnings.join('; '))
    if (failures.length > 0) return { error: `Couldn't take these lights over from a running scene: ${failures.join('; ')}` }
    stoppedAnyTicker = touchedTickers > 0
  }
  await waitForPendingClose(configId)
  if ((hadSession || stoppedAnyTicker) && !isStreaming(configId)) {
    const { status, body } = await fetchV2Resource(bridge.ip, `entertainment_configuration/${configId}`, bridge.appKey, {
      method: 'PUT',
      body: { action: 'start' },
    })
    if (status >= 400 || body?.errors?.length) {
      return { error: `Bridge refused to restart streaming on this area (${status}): ${JSON.stringify(body?.errors ?? body).slice(0, 300)}` }
    }
  }
  return {}
}

app.post('/entertainment/start', async (req, res) => {
  const { ip, configId, lightIds } = req.body ?? {}
  if (!ip || !configId) {
    return res.status(400).json({ error: 'Missing ip or configId' })
  }
  const bridgeId = getBridgeIdByIp(ip)
  const bridge = bridgeId ? getBridge(bridgeId) : null
  const appKey = bridge?.appKey
  const clientKey = bridge?.clientKey
  if (!appKey) {
    return res.status(400).json({ error: 'No appKey on file for this bridge -- re-pair it before streaming.' })
  }
  if (!clientKey) {
    return res.status(400).json({ error: 'No clientKey on file for this bridge -- re-pair it before streaming.' })
  }
  try {
    const takeover = await takeStreamLightsFromTickers(bridge, configId, lightIds)
    if (takeover.error) return res.status(502).json({ error: takeover.error })
    const generation = await startEntertainmentStream({ ip, appKey, clientKey, configId, lightIds, source: 'manual' })
    res.json({ ok: true, generation })
  } catch (err) {
    console.error('[heyhue-server] POST /entertainment/start failed:', err)
    res.status(502).json({ error: err.message })
  }
})

app.post('/entertainment/claim', (req, res) => {
  const { configId } = req.body ?? {}
  if (!configId) return res.status(400).json({ error: 'Missing configId' })
  res.json({ generation: claimEntertainmentGeneration(configId) })
})

app.post('/entertainment/stop', (req, res) => {
  const { configId } = req.body ?? {}
  if (!configId) return res.status(400).json({ error: 'Missing configId' })
  stopEntertainmentStream(configId)
  res.json({ ok: true })
})

app.get('/entertainment/stop-behavior', (req, res) => {
  const { configId } = req.query
  if (!configId) return res.status(400).json({ error: 'Missing configId' })
  res.json(getStopBehavior(configId))
})

app.put('/entertainment/stop-behavior', (req, res) => {
  const { configId, behavior } = req.body ?? {}
  if (!configId || !behavior) return res.status(400).json({ error: 'Missing configId or behavior' })
  saveStopBehavior(configId, behavior)
  res.json({ ok: true })
})

app.delete('/entertainment/stop-behavior', (req, res) => {
  const { configId } = req.query
  if (!configId) return res.status(400).json({ error: 'Missing configId' })
  deleteStopBehavior(configId)
  res.json({ ok: true })
})

app.post('/entertainment/pause', (req, res) => {
  const { configId } = req.body ?? {}
  if (!configId) return res.status(400).json({ error: 'Missing configId' })
  pauseEntertainmentStream(configId)
  res.json({ ok: true })
})

app.post('/entertainment/resume', (req, res) => {
  const { configId } = req.body ?? {}
  if (!configId) return res.status(400).json({ error: 'Missing configId' })
  resumeEntertainmentStream(configId)
  res.json({ ok: true })
})

app.post('/entertainment/set', (req, res) => {
  const { configId, channels, generation, lightUpdates, musicBackground, releaseChannelIds } = req.body ?? {}
  if (!configId || !Array.isArray(channels)) {
    return res.status(400).json({ error: 'Missing configId or channels array' })
  }
  try {
    setEntertainmentChannels(configId, channels, generation, Array.isArray(releaseChannelIds) ? releaseChannelIds : [])
    if (Array.isArray(lightUpdates) && lightUpdates.length > 0) broadcastEntertainmentPreview(lightUpdates)
    if (musicBackground) broadcastMusicBackground(musicBackground)
    res.json({ ok: true })
  } catch (err) {
    const reason = !isStreaming(configId) && recentCloseReason(configId) === 'released' ? 'released' : undefined
    res.status(409).json(reason ? { error: err.message, reason } : { error: err.message })
  }
})

app.get('/entertainment/sessions', (req, res) => {
  res.json(listSessions())
})

app.post('/entertainment/:configId/desktop-audio/start', (req, res) => {
  const { channelIds } = req.body ?? {}
  try {
    startDesktopAudioSync(req.params.configId, channelIds)
    res.json({ ok: true })
  } catch (err) {
    res.status(400).json({ error: err.message })
  }
})

app.post('/entertainment/:configId/desktop-audio/stop', (req, res) => {
  stopDesktopAudioSync(req.params.configId)
  res.json({ ok: true })
})

app.get('/entertainment/desktop-audio/running', (req, res) => {
  res.json(listDesktopAudioSyncConfigIds())
})

function slugifyDumpName(value) {
  const base = String(value).split('/')[0] || 'request'
  const slug = base
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug || 'request'
}

app.post('/local/dump-to-file', (req, res) => {
  const { path: reqPath, method, url, data, apiVersion } = req.body ?? {}
  if (!reqPath || !method) {
    return res.status(400).json({ error: 'Missing path or method in request body' })
  }
  const dumpDir = path.join(__dirname, 'exports', 'dumps', slugifyDumpName(apiVersion || 'misc'))
  fs.mkdirSync(dumpDir, { recursive: true })
  const outPath = path.join(dumpDir, `${slugifyDumpName(reqPath)}.dump.json`)
  fs.writeFileSync(outPath, JSON.stringify({ capturedAt: new Date().toISOString(), path: reqPath, method, url, data }, null, 2))
  res.json({ ok: true, path: outPath })
})

let cachedRemoteBridgeId = null
async function resolveRemoteBridgeId(current) {
  if (cachedRemoteBridgeId) return cachedRemoteBridgeId
  try {
    const res = await fetch(`${HUE_V2_REMOTE_BASE}/bridge`, {
      headers: { Authorization: `Bearer ${current.accessToken}`, 'hue-application-key': current.username },
    })
    const payload = await res.json().catch(() => ({}))
    const bridgeId = payload?.data?.[0]?.bridge_id
    if (bridgeId) cachedRemoteBridgeId = bridgeId
    return bridgeId ?? null
  } catch {
    return null
  }
}

async function proxyRemoteV2Resource(req, res) {
  try {
    const current = await ensureFreshSession()
    if (!current) {
      return res.status(401).json({ error: 'Not connected to a remote bridge.' })
    }

    const resourcePath = req.params.id ? `${req.params.resource}/${req.params.id}` : req.params.resource
    const hasBody = req.method === 'PUT' || req.method === 'POST'
    const bridgeRes = await fetch(`${HUE_V2_REMOTE_BASE}/${resourcePath}`, {
      method: req.method,
      headers: {
        Authorization: `Bearer ${current.accessToken}`,
        'hue-application-key': current.username,
        ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
      },
      body: hasBody ? JSON.stringify(req.body) : undefined,
    })
    const payload = await bridgeRes.json().catch(() => ({}))
    logRejectedMutation('remote', req, resourcePath, bridgeRes.status, payload)
    if (req.method === 'GET' && req.params.resource === 'device' && bridgeRes.ok) {
      const bridgeId = await resolveRemoteBridgeId(current)
      if (bridgeId) recordDeviceVersionsFromBody(bridgeId, payload)
    }
    res.status(bridgeRes.status).json(payload)
  } catch (err) {
    console.error(`[heyhue-server] ${req.method} /remote/clip-v2/${req.params.resource} failed:`, err)
    res.status(502).json({ error: err.message })
  }
}

app.get('/remote/clip-v2/:resource', proxyRemoteV2Resource)
app.post('/remote/clip-v2/:resource', proxyRemoteV2Resource)
app.get('/remote/clip-v2/:resource/:id', proxyRemoteV2Resource)
app.put('/remote/clip-v2/:resource/:id', proxyRemoteV2Resource)
app.delete('/remote/clip-v2/:resource/:id', proxyRemoteV2Resource)

app.get('/remote/clip-v2-resource', async (req, res) => {
  try {
    const current = await ensureFreshSession()
    if (!current) {
      return res.status(401).json({ error: 'Not connected to a remote bridge.' })
    }
    const bridgeRes = await fetch(HUE_V2_REMOTE_BASE, {
      headers: { Authorization: `Bearer ${current.accessToken}`, 'hue-application-key': current.username },
    })
    const payload = await bridgeRes.json().catch(() => ({}))
    res.status(bridgeRes.status).json(payload)
  } catch (err) {
    console.error('[heyhue-server] GET /remote/clip-v2-resource failed:', err)
    res.status(502).json({ error: err.message })
  }
})

async function proxyRemoteV1Resource(req, res) {
  try {
    const current = await ensureFreshSession()
    if (!current) {
      return res.status(401).json({ error: 'Not connected to a remote bridge.' })
    }

    const hasBody = req.method === 'PUT' || req.method === 'POST'
    const bridgeRes = await fetch(`${HUE_API_BASE}/bridge/${current.username}/${req.params[0]}`, {
      method: req.method,
      headers: {
        Authorization: `Bearer ${current.accessToken}`,
        ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
      },
      body: hasBody ? JSON.stringify(req.body) : undefined,
    })
    const payload = await bridgeRes.json().catch(() => ({}))
    const errorEntry = Array.isArray(payload) ? payload.find((entry) => entry?.error) : null
    if (!bridgeRes.ok || errorEntry) {
      return res.status(502).json({
        error: errorEntry?.error?.description ?? `Bridge responded ${bridgeRes.status}`,
      })
    }
    res.json(payload)
  } catch (err) {
    console.error(`[heyhue-server] ${req.method} /remote/api-v1/${req.params[0]} failed:`, err)
    res.status(502).json({ error: err.message })
  }
}

app.get('/remote/api-v1/*', proxyRemoteV1Resource)
app.post('/remote/api-v1/*', proxyRemoteV1Resource)
app.put('/remote/api-v1/*', proxyRemoteV1Resource)
app.delete('/remote/api-v1/*', proxyRemoteV1Resource)

app.use((err, req, res, _next) => {
  console.error(`[heyhue-server] unhandled error in ${req.method} ${req.path}:`, err)
  res.status(500).json({ error: 'Internal server error' })
})

const certPath = path.join(__dirname, '..', 'certs', 'dev-cert.pem')
const keyPath = path.join(__dirname, '..', 'certs', 'dev-key.pem')
if (!fs.existsSync(certPath) || !fs.existsSync(keyPath)) {
  console.error(
    '[heyhue-server] certs/dev-cert.pem and/or certs/dev-key.pem are missing -- run `npm run setup:https` from the project root first (one-time setup, see README.md).',
  )
  process.exit(1)
}
const httpsOptions = {
  cert: fs.readFileSync(certPath),
  key: fs.readFileSync(keyPath),
}

https.createServer(httpsOptions, app).listen(PORT, () => {
  console.log(`[heyhue-server] listening on https://localhost:${PORT}`)
})

async function shutdown() {
  stopAllDesktopAudioSync()
  await stopAllSceneTickers()
  await closeAllSessions()
  process.exit(0)
}
process.on('SIGINT', () => void shutdown())
process.on('SIGTERM', () => void shutdown())

void startAutomationEngine()

void startTelegramBot()

reconcileOrphanedStressRuns()
