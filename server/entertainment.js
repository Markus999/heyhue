import https from 'node:https'
import { randomUUID } from 'node:crypto'
import { dtls } from 'node-dtls-client'
import { insecureAgent, sanitizeIp, fetchV2Resource } from './discovery.js'
import { getStopBehavior } from './db.js'
import { recordEntertainmentHandshakeResult, recordEntertainmentPacketSent } from './newrelicIntegration.js'

const STREAM_PORT = 2100
export const SEND_INTERVAL_MS = 20
// The bridge ends a stream after about 10 s without packets. One without channels keeps it open and leaves the lights alone.
const KEEP_ALIVE_INTERVAL_MS = 1000

const HANDSHAKE_MAX_ATTEMPTS = 3
const HANDSHAKE_RETRY_DELAY_MS = 500

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function getApplicationId(ip, appKey) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      `https://${ip}/auth/v1`,
      { method: 'GET', agent: insecureAgent, timeout: 5000, headers: { 'hue-application-key': appKey } },
      (res) => {
        res.resume()
        res.on('end', () => {
          const id = res.headers['hue-application-id']
          if (res.statusCode !== 200 || !id) {
            reject(new Error(`Bridge rejected /auth/v1 (HTTP ${res.statusCode})`))
            return
          }
          resolve(Array.isArray(id) ? id[0] : id)
        })
      },
    )
    req.on('timeout', () => req.destroy(new Error(`Timed out reaching ${ip}`)))
    req.on('error', reject)
    req.end()
  })
}

function buildPacket(configId, channels) {
  const header = Buffer.alloc(16)
  header.write('HueStream', 0, 'ascii')
  header[9] = 0x02
  header[10] = 0x00
  header[11] = 0x00
  header[12] = 0x00
  header[13] = 0x00
  header[14] = 0x00
  header[15] = 0x00
  const idBuf = Buffer.from(configId, 'ascii')
  const channelBufs = channels.map(({ channelId, values }) => {
    const buf = Buffer.alloc(7)
    buf[0] = channelId
    buf.writeUInt16BE(values[0], 1)
    buf.writeUInt16BE(values[1], 3)
    buf.writeUInt16BE(values[2], 5)
    return buf
  })
  return Buffer.concat([header, idBuf, ...channelBufs])
}

function to16(v8) {
  return Math.max(0, Math.min(65535, Math.round(v8 * 257)))
}

const sessions = new Map()

export function isStreaming(configId) {
  return sessions.has(configId)
}

export function pauseEntertainmentStream(configId) {
  const session = sessions.get(configId)
  if (session) session.paused = true
}

export function resumeEntertainmentStream(configId) {
  const session = sessions.get(configId)
  if (session) session.paused = false
}

export function claimEntertainmentGeneration(configId) {
  const session = sessions.get(configId)
  if (!session) return null
  session.generation = randomUUID()
  return session.generation
}

export function listSessions() {
  return [...sessions.entries()].map(([configId, session]) => ({
    configId,
    ip: session.ip,
    channels: [...session.channels.entries()].map(([channelId, values]) => ({
      channelId,
      r: Math.round(values[0] / 257),
      g: Math.round(values[1] / 257),
      b: Math.round(values[2] / 257),
    })),
    lastSentAt: session.lastSentAt,
    lastError: session.lastError,
    paused: session.paused,
  }))
}

const recentCloseReasons = new Map()
const CLOSE_REASON_TTL_MS = 60_000

export function recentCloseReason(configId) {
  const entry = recentCloseReasons.get(configId)
  if (!entry) return null
  if (Date.now() - entry.at > CLOSE_REASON_TTL_MS) {
    recentCloseReasons.delete(configId)
    return null
  }
  return entry.reason
}

const closing = new Set()

function closesInFlight(configId) {
  return [...closing].filter((entry) => entry.configId === configId)
}

export function waitForPendingClose(configId) {
  return Promise.all(closesInFlight(configId).map((entry) => entry.promise))
}

export function listSessionTargets() {
  const targets = [...sessions.entries()].map(([configId, session]) => ({ configId, ip: session.ip, lightIds: session.lightIds }))
  for (const { configId, session } of closing) {
    if (!targets.some((t) => t.configId === configId)) targets.push({ configId, ip: session.ip, lightIds: session.lightIds })
  }
  return targets
}

export function closeEntertainmentSession(configId, { reason, excludeLightIds } = {}) {
  const session = sessions.get(configId)
  const inFlight = closesInFlight(configId)
  if (!session && inFlight.length === 0) return Promise.resolve(null)
  if (reason) recentCloseReasons.set(configId, { reason, at: Date.now() })
  if (!session) {
    for (const entry of inFlight) if (excludeLightIds) entry.excludes.push(excludeLightIds)
    return Promise.all(inFlight.map((entry) => entry.promise)).then((errors) => errors.find(Boolean) ?? null)
  }
  const entry = { configId, session, promise: null, excludes: excludeLightIds ? [excludeLightIds] : [] }
  closing.add(entry)
  entry.promise = runClose(configId, session, entry).finally(() => closing.delete(entry))
  return entry.promise
}

async function runClose(configId, session, entry) {
  clearInterval(session.timer)
  if (sessions.get(configId) === session) sessions.delete(configId)
  try {
    session.socket.close()
  } catch {
  }
  const notifyBridge = async () => {
    if (!session.ip || !session.appKey) return null
    try {
      const { status, body } = await fetchV2Resource(session.ip, `entertainment_configuration/${configId}`, session.appKey, {
        method: 'PUT',
        body: { action: 'stop' },
      })
      if (status < 400 && !body?.errors?.length) return null
      const message = `bridge answered action:stop with ${status}: ${JSON.stringify(body?.errors ?? body).slice(0, 300)}`
      console.error(`[heyhue-server] failed to notify bridge of stream stop (${configId}):`, message)
      return message
    } catch (err) {
      console.error(`[heyhue-server] failed to notify bridge of stream stop (${configId}):`, err.message)
      return err.message
    }
  }
  await session.restarting
  const notifyError = await notifyBridge()
  const excluded = new Set(entry.excludes.flatMap((ids) => [...ids]))
  await applyStopBehavior(configId, session, excluded).catch((err) => {
    console.error(`[heyhue-server] stop-behavior failed (${configId}):`, err.message)
  })
  return notifyError
}

export async function closeAllSessions() {
  const inFlight = [...closing].map((entry) => entry.promise)
  await Promise.all([...[...sessions.keys()].map((configId) => closeEntertainmentSession(configId)), ...inFlight])
}

const WARM_WHITE_MIREK = 366
const NIGHTLIGHT_MIREK = 450

async function applyStopBehavior(configId, { ip, appKey, lightIds: sessionLightIds }, excluded) {
  const lightIds = (sessionLightIds ?? []).filter((id) => !excluded.has(id))
  if (!ip || !appKey || lightIds.length === 0) return
  const behavior = getStopBehavior(configId)
  if (!behavior || behavior.kind === 'none') return

  if (behavior.kind === 'scene') {
    if (!behavior.sceneId) return
    if (lightIds.length === sessionLightIds.length) {
      await fetchV2Resource(ip, `scene/${behavior.sceneId}`, appKey, { method: 'PUT', body: { recall: { action: 'active' } } })
    } else {
      await applySceneToLights(ip, appKey, behavior.sceneId, new Set(lightIds))
    }
    return
  }

  for (const lightId of lightIds) {
    if (behavior.kind === 'off') {
      await fetchV2Resource(ip, `light/${lightId}`, appKey, { method: 'PUT', body: { on: { on: false } } })
    } else if (behavior.kind === 'bright') {
      await fetchV2Resource(ip, `light/${lightId}`, appKey, {
        method: 'PUT',
        body: { on: { on: true }, dimming: { brightness: 100 }, color_temperature: { mirek: WARM_WHITE_MIREK } },
      })
    } else if (behavior.kind === 'dimmed') {
      await fetchV2Resource(ip, `light/${lightId}`, appKey, {
        method: 'PUT',
        body: { on: { on: true }, dimming: { brightness: 40 }, color_temperature: { mirek: WARM_WHITE_MIREK } },
      })
    } else if (behavior.kind === 'nightlight') {
      await fetchV2Resource(ip, `light/${lightId}`, appKey, {
        method: 'PUT',
        body: { on: { on: true }, dimming: { brightness: 2 }, color_temperature: { mirek: NIGHTLIGHT_MIREK } },
      })
    } else if (behavior.kind === 'last-powerup') {
      await applyLastPowerup(ip, appKey, lightId)
    }
  }
}

async function applySceneToLights(ip, appKey, sceneId, lightIds) {
  const { body } = await fetchV2Resource(ip, `scene/${sceneId}`, appKey)
  for (const { target, action } of body?.data?.[0]?.actions ?? []) {
    if (target?.rtype !== 'light' || !lightIds.has(target.rid) || !action) continue
    await fetchV2Resource(ip, `light/${target.rid}`, appKey, { method: 'PUT', body: action })
  }
}

async function applyLastPowerup(ip, appKey, lightId) {
  const { body } = await fetchV2Resource(ip, `light/${lightId}`, appKey)
  const powerup = body?.data?.[0]?.powerup
  if (!powerup) return
  const state = {}
  if (powerup.on?.mode === 'on') state.on = { on: Boolean(powerup.on.on?.on) }
  if (powerup.dimming?.mode === 'dimming' && typeof powerup.dimming.dimming?.brightness === 'number') {
    state.dimming = { brightness: powerup.dimming.dimming.brightness }
  }
  if (powerup.color?.mode === 'color_temperature' && powerup.color.color_temperature?.mirek) {
    state.color_temperature = { mirek: powerup.color.color_temperature.mirek }
  } else if (powerup.color?.mode === 'color' && powerup.color.color?.xy) {
    state.color = { xy: powerup.color.color.xy }
  }
  if (Object.keys(state).length > 0) await fetchV2Resource(ip, `light/${lightId}`, appKey, { method: 'PUT', body: state })
}

export async function startEntertainmentStream({ ip: rawIp, appKey, clientKey, configId, lightIds, source = 'manual' }) {
  const existing = sessions.get(configId)
  if (existing) {
    existing.paused = false
    existing.generation = randomUUID()
    return existing.generation
  }

  const ip = sanitizeIp(rawIp)

  const identity = await getApplicationId(ip, appKey)
  const psk = Buffer.from(clientKey, 'hex')

  const attemptHandshake = () =>
    new Promise((resolve, reject) => {
      const s = dtls.createSocket({
        type: 'udp4',
        address: ip,
        port: STREAM_PORT,
        psk: { [identity]: psk },
        ciphers: ['TLS_PSK_WITH_AES_128_GCM_SHA256'],
        timeout: 5000,
      })
      const onConnected = () => {
        s.removeListener('error', onError)
        resolve(s)
      }
      const onError = (err) => {
        s.removeListener('connected', onConnected)
        reject(err)
      }
      s.once('connected', onConnected)
      s.once('error', onError)
    })

  const connect = async () => {
    for (let attempt = 1; ; attempt++) {
      try {
        const connected = await attemptHandshake()
        recordEntertainmentHandshakeResult(true, source)
        return connected
      } catch (err) {
        recordEntertainmentHandshakeResult(false, source)
        if (attempt >= HANDSHAKE_MAX_ATTEMPTS) throw err
        console.error(`[heyhue-server] entertainment DTLS handshake attempt ${attempt} failed (${configId}), retrying:`, err.message)
        await sleep(HANDSHAKE_RETRY_DELAY_MS)
      }
    }
  }
  const socket = await connect()

  const channels = new Map()
  const session = {
    socket,
    connect,
    restarting: null,
    streamedChannelIds: new Set(),
    channels,
    timer: null,
    lastPacketAt: 0,
    lastSentAt: null,
    lastError: null,
    paused: false,
    ip,
    appKey,
    lightIds: lightIds ?? [],
    generation: randomUUID(),
  }
  const timer = setInterval(() => {
    if (session.restarting) return
    const idle = session.paused || channels.size === 0
    if (idle && Date.now() - session.lastPacketAt < KEEP_ALIVE_INTERVAL_MS) return
    session.lastPacketAt = Date.now()
    const outgoing = idle ? [] : [...channels.entries()].map(([channelId, values]) => ({ channelId, values }))
    const packet = buildPacket(configId, outgoing)
    for (const { channelId } of outgoing) session.streamedChannelIds.add(channelId)
    session.socket.send(packet, (err) => {
      recordEntertainmentPacketSent(!err, source)
      if (err) {
        session.lastError = err.message
        console.error(`[heyhue-server] entertainment send failed (${configId}):`, err.message)
      } else {
        session.lastSentAt = Date.now()
        session.lastError = null
      }
    })
  }, SEND_INTERVAL_MS)
  session.timer = timer

  sessions.set(configId, session)
  watchSocket(configId, session)
  recentCloseReasons.delete(configId)
  return session.generation
}

function watchSocket(configId, session) {
  const { socket } = session
  const isCurrent = () => sessions.get(configId) === session && session.socket === socket && !session.restarting
  socket.on('error', (err) => {
    if (!isCurrent()) return
    console.error(`[heyhue-server] entertainment DTLS socket error (${configId}):`, err.message)
    void closeEntertainmentSession(configId)
  })
  socket.on('close', () => {
    if (isCurrent()) void closeEntertainmentSession(configId)
  })
}

async function restartSession(configId, session) {
  const isOpen = () => sessions.get(configId) === session
  const putAction = async (action) => {
    const { status, body } = await fetchV2Resource(session.ip, `entertainment_configuration/${configId}`, session.appKey, {
      method: 'PUT',
      body: { action },
    })
    if (status >= 400 || body?.errors?.length) {
      throw new Error(`bridge answered action:${action} with ${status}: ${JSON.stringify(body?.errors ?? body).slice(0, 300)}`)
    }
  }
  try {
    session.socket.close()
  } catch {
  }
  await putAction('stop')
  if (!isOpen()) return
  await putAction('start')
  if (!isOpen()) return
  const socket = await session.connect()
  if (!isOpen()) {
    socket.close()
    return
  }
  session.socket = socket
  session.streamedChannelIds = new Set()
  watchSocket(configId, session)
}

function scheduleRestart(configId, session) {
  if (session.restarting) return
  session.restarting = Promise.resolve()
    .then(() => restartSession(configId, session))
    .then(
      () => null,
      (err) => err,
    )
    .then((err) => {
      session.restarting = null
      if (!err) return
      console.error(`[heyhue-server] entertainment stream restart failed (${configId}):`, err.message)
      if (sessions.get(configId) === session) void closeEntertainmentSession(configId)
    })
}

export function stopEntertainmentStream(configId) {
  void closeEntertainmentSession(configId)
}

export function setEntertainmentChannels(configId, channels, generation, releaseChannelIds = []) {
  const session = sessions.get(configId)
  if (!session) throw new Error('No active stream for this entertainment configuration')
  if (generation !== undefined && generation !== session.generation) {
    throw new Error('Superseded by a newer capture of this entertainment configuration')
  }
  for (const channelId of releaseChannelIds) session.channels.delete(channelId)
  if (releaseChannelIds.some((channelId) => session.streamedChannelIds.has(channelId))) scheduleRestart(configId, session)
  for (const { channelId, r, g, b } of channels) {
    session.channels.set(channelId, [to16(r), to16(g), to16(b)])
  }
}
