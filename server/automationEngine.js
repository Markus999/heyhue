import https from 'node:https'
import { StringDecoder } from 'node:string_decoder'
import { getTimes as getSunCalcTimes } from 'suncalc'
import { getActionModule } from './actionModules/index.js'
import { decryptModuleServiceConfig } from './settingsSecrets.js'
import {
  getBridge,
  getScheduleEndSnapshot,
  getSetting,
  listAutomations,
  listBridges,
  logEvent,
  setBridgeHeartbeatSceneId,
  setScheduleEndSnapshot,
} from './db.js'
import { recordAutomationActionFired, recordEventstreamHeartbeat, recordEventStreamItem } from './newrelicIntegration.js'
import { fetchV2Resource, HEARTBEAT_PRIORITY, insecureAgent, isBridgeDown, onBridgeRecovered } from './discovery.js'
import { seedFromBridge, updateSensorValue } from './sensorValueCache.js'
import { releaseLights } from './lightRelease.js'

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function createSseParser(onContainers) {
  const decoder = new StringDecoder('utf8')
  let buffer = ''
  return function feed(chunk) {
    buffer += decoder.write(chunk).replaceAll('\r\n', '\n')
    let boundary
    while ((boundary = buffer.indexOf('\n\n')) !== -1) {
      const rawEvent = buffer.slice(0, boundary)
      buffer = buffer.slice(boundary + 2)
      const dataLines = rawEvent
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trim())
      if (dataLines.length === 0) continue
      try {
        onContainers(JSON.parse(dataLines.join('\n')))
      } catch {
      }
    }
  }
}

function getAtPath(obj, dotPath) {
  return dotPath.split('.').reduce((acc, key) => (acc == null ? undefined : acc[key]), obj)
}

function compareValues(operator, actual, expected) {
  switch (operator) {
    case 'eq':
      return String(actual) === String(expected)
    case 'neq':
      return String(actual) !== String(expected)
    case 'gt':
      return Number(actual) > Number(expected)
    case 'gte':
      return Number(actual) >= Number(expected)
    case 'lt':
      return Number(actual) < Number(expected)
    case 'lte':
      return Number(actual) <= Number(expected)
    default:
      return false
  }
}

function effectiveEventstreamTrigger(trigger) {
  if (trigger.type === 'eventstream') return trigger
  if (trigger.type === 'automation-gate' && trigger.innerTrigger?.type === 'eventstream') return trigger.innerTrigger
  return null
}

export function automationMatches(automation, item) {
  const trigger = effectiveEventstreamTrigger(automation.trigger)
  if (!trigger) return false
  if (trigger.resourceType && item.type !== trigger.resourceType) return false
  if (trigger.resourceId && item.id !== trigger.resourceId) return false
  const actual = getAtPath(item, trigger.field)
  if (actual === undefined) return false
  return compareValues(trigger.operator, actual, trigger.value)
}

export async function runAction(action, ctx = {}) {
  try {
    await runActionBody(action, ctx)
    recordAutomationActionFired(action, ctx, true)
  } catch (err) {
    recordAutomationActionFired(action, ctx, false, err.message)
    throw err
  }
}

async function releaseActionLights(bridge, action) {
  let lightIds
  try {
    lightIds = await resolveActionLightIds(bridge, action)
  } catch (err) {
    console.warn(`[automation-engine] couldn't resolve the lights of ${action.resourceType}/${action.resourceId}, writing without releasing them:`, err.message)
    return
  }
  if (lightIds.length === 0) return
  const { failures, warnings } = await releaseLights(bridge, lightIds)
  if (warnings.length > 0) console.warn('[automation-engine] writing despite:', warnings.join('; '))
  if (failures.length > 0) throw new Error(`Couldn't take these lights over from what was driving them: ${failures.join('; ')}`)
}

async function runActionBody(action, ctx) {
  if (action.type === 'webhook') {
    const res = await fetch(action.url, {
      method: action.method ?? 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        automation: ctx.automationName ?? null,
        event: ctx.item ?? null,
        triggeredAt: new Date().toISOString(),
      }),
    })
    if (!res.ok) throw new Error(`Webhook responded ${res.status}`)
    return
  }

  if (action.type === 'setState') {
    const targetBridgeId = action.bridgeId ?? ctx.bridgeId
    const bridge = targetBridgeId ? getBridge(targetBridgeId) : null
    if (!bridge) {
      throw new Error('No bridge to act on -- pair locally to at least one bridge so automations can reach it.')
    }
    const resourceIds = action.resourceIds && action.resourceIds.length > 0 ? action.resourceIds : [action.resourceId]
    await releaseActionLights(bridge, action)
    for (const resourceId of resourceIds) {
      const { status, body } = await fetchV2Resource(
        bridge.ip,
        `${action.resourceType}/${resourceId}`,
        bridge.appKey,
        { method: 'PUT', body: action.body },
      )
      if (status >= 400) throw new Error(`Bridge responded ${status}: ${JSON.stringify(body)}`)
    }
    return
  }

  if (action.type === 'module') {
    const actionModule = getActionModule(action.moduleId)
    if (!actionModule) throw new Error(`Unknown action module: ${action.moduleId}`)
    const rawServiceConfig = getSetting('actionModuleServiceConfig')?.[action.moduleId] ?? {}
    const serviceConfig = decryptModuleServiceConfig(action.moduleId, rawServiceConfig)
    await actionModule.send({ ...serviceConfig, ...(action.config ?? {}) }, {
      automationName: ctx.automationName ?? null,
      item: ctx.item ?? null,
      triggeredAt: new Date().toISOString(),
    })
    return
  }

  throw new Error(`Unknown action type: ${action.type}`)
}

function automationsForBridge(bridgeId) {
  return listAutomations().filter(
    (automation) =>
      automation.enabled &&
      effectiveEventstreamTrigger(automation.trigger) !== null &&
      (automation.bridgeId === bridgeId || automation.bridgeId == null),
  )
}

const AUTOMATION_COOLDOWN_MS = 1000
const lastFiredAt = new Map()

function fireIfNotCoolingDown(automation, item, bridgeId) {
  const now = Date.now()
  if (now - (lastFiredAt.get(automation.id) ?? 0) < AUTOMATION_COOLDOWN_MS) return
  lastFiredAt.set(automation.id, now)
  runAction(automation.action, { automationId: automation.id, automationName: automation.name, item, bridgeId }).catch((err) => {
    console.error(`[automation-engine] action for "${automation.name}" (bridge ${bridgeId}) failed:`, err.message)
  })
}

function handleContainers(containers, bridgeId, heartbeatSceneId, onHeartbeat) {
  const automations = automationsForBridge(bridgeId)
  const loggingEnabled = getSetting('eventLoggingEnabled')

  for (const container of containers) {
    for (const item of container.data ?? []) {
      if (heartbeatSceneId && item.type === 'scene' && item.id === heartbeatSceneId) {
        onHeartbeat()
        continue
      }
      updateSensorValue(item)
      if (loggingEnabled) logEvent({ bridgeId, resourceType: item.type, resourceId: item.id, raw: item })
      recordEventStreamItem(bridgeId, container.type, item)

      for (const automation of automations) {
        if (!automationMatches(automation, item)) continue
        if (automation.trigger.type === 'automation-gate') {
          void evaluateAutomationGateThenFire(automation, item, bridgeId)
        } else {
          fireIfNotCoolingDown(automation, item, bridgeId)
        }
      }
    }
  }
}

async function isGateActive(trigger) {
  const bridge = getBridge(trigger.bridgeId)
  if (!bridge) return false
  const { status, body } = await fetchV2Resource(bridge.ip, `behavior_instance/${trigger.behaviorInstanceId}`, bridge.appKey)
  if (status >= 400) return false
  const instance = body?.data?.[0]
  if (!instance?.enabled) return false
  return evaluateNaturalWakeUpWindow(instance)
}

function evaluateNaturalWakeUpWindow(instance) {
  const when = instance.configuration?.when
  const timePoint = when?.time_point?.time
  const days = when?.recurrence_days
  const durationSeconds = instance.configuration?.fade_in_duration?.seconds
  if (!timePoint || !Array.isArray(days) || typeof durationSeconds !== 'number') {
    console.error(
      `[automation-engine] automation-gate: behavior_instance "${instance.id}" has a configuration shape this gate doesn't know how to evaluate -- treating it as inactive`,
    )
    return false
  }

  const now = new Date()
  const { dayName, minuteOfDay } = nowInTimezone(now, resolveTimezone())
  if (!days.includes(dayName)) return false

  const startMinutes = timePoint.hour * 60 + timePoint.minute
  const nowMinutes = minuteOfDay + now.getSeconds() / 60
  const endMinutes = startMinutes + durationSeconds / 60
  return nowMinutes >= startMinutes && nowMinutes <= endMinutes
}

async function evaluateAutomationGateThenFire(automation, item, bridgeId) {
  try {
    const active = await isGateActive(automation.trigger)
    if (!active) return
    fireIfNotCoolingDown(automation, item, bridgeId)
  } catch (err) {
    console.error(`[automation-engine] gate check for "${automation.name}" failed:`, err.message)
  }
}

export function findWebhookAutomation(slug) {
  return (
    listAutomations().find(
      (automation) => automation.enabled && automation.trigger.type === 'webhook' && automation.trigger.slug === slug,
    ) ?? null
  )
}

export function fireWebhookAutomation(automation, body) {
  const bridgeId = automation.bridgeId ?? listBridges()[0]?.bridgeId
  fireIfNotCoolingDown(automation, body, bridgeId)
}

const CONNECT_TIMEOUT_MS = 8000

const HEARTBEAT_INTERVAL_MS = 60_000
const HEARTBEAT_TIMEOUT_MS = 20_000
const HEARTBEAT_SPEEDS = [0.41, 0.59]
const HEARTBEAT_SCENE_NAME = 'HeyHue Heartbeat (internal)'

async function ensureHeartbeatScene(bridge) {
  if (bridge.heartbeatSceneId) {
    const { status, body } = await fetchV2Resource(bridge.ip, `scene/${bridge.heartbeatSceneId}`, bridge.appKey)
    if (status < 400) return { sceneId: bridge.heartbeatSceneId, speed: body.data?.[0]?.speed }
  }
  const [{ body: roomsBody }, { body: devicesBody }] = await Promise.all([
    fetchV2Resource(bridge.ip, 'room', bridge.appKey),
    fetchV2Resource(bridge.ip, 'device', bridge.appKey),
  ])
  for (const room of roomsBody.data ?? []) {
    const deviceIds = new Set((room.children ?? []).filter((c) => c.rtype === 'device').map((c) => c.rid))
    const lightIds = (devicesBody.data ?? []).filter((d) => deviceIds.has(d.id)).flatMap(deviceLightIds)
    if (lightIds.length === 0) continue
    const actions = []
    for (const lightId of lightIds) {
      const { body: lightBody } = await fetchV2Resource(bridge.ip, `light/${lightId}`, bridge.appKey)
      const light = lightBody.data?.[0]
      const action = {}
      if (light?.on) action.on = { on: light.on.on }
      if (light?.dimming?.brightness !== undefined) action.dimming = { brightness: light.dimming.brightness }
      if (light?.color_temperature?.mirek_valid && light.color_temperature.mirek != null) {
        action.color_temperature = { mirek: light.color_temperature.mirek }
      } else if (light?.color?.xy) {
        action.color = { xy: light.color.xy }
      }
      actions.push({ target: { rid: lightId, rtype: 'light' }, action })
    }
    const { body } = await fetchV2Resource(bridge.ip, 'scene', bridge.appKey, {
      method: 'POST',
      body: { metadata: { name: HEARTBEAT_SCENE_NAME }, group: { rid: room.id, rtype: 'room' }, actions },
    })
    const sceneId = body?.data?.[0]?.rid
    if (!sceneId) return null
    setBridgeHeartbeatSceneId(bridge.bridgeId, sceneId)
    bridge.heartbeatSceneId = sceneId
    return { sceneId }
  }
  return null
}

async function streamOnce(bridge, { onConnected, onHealthy }) {
  const heartbeatScene = await ensureHeartbeatScene(bridge)
  const heartbeatSceneId = heartbeatScene?.sceneId
  void seedFromBridge(bridge, fetchV2Resource)
  return new Promise((resolve, reject) => {
    let heartbeatTimer = null
    let awaitingSince = null
    let speed = heartbeatScene?.speed

    const onHeartbeat = () => {
      awaitingSince = null
      onHealthy()
      recordEventstreamHeartbeat(bridge.bridgeId)
    }
    const feed = createSseParser((containers) => handleContainers(containers, bridge.bridgeId, heartbeatSceneId, onHeartbeat))

    const req = https.request(
      `https://${bridge.ip}/eventstream/clip/v2`,
      {
        method: 'GET',
        agent: insecureAgent,
        headers: { 'hue-application-key': bridge.appKey, Accept: 'text/event-stream' },
      },
      (res) => {
        clearTimeout(connectTimer)
        if (res.statusCode !== 200) {
          res.resume()
          reject(new Error(`Bridge responded ${res.statusCode}`))
          return
        }
        onConnected()
        res.on('data', feed)
        res.on('end', () => {
          if (heartbeatTimer) clearInterval(heartbeatTimer)
          resolve()
        })
        res.on('error', (err) => {
          if (heartbeatTimer) clearInterval(heartbeatTimer)
          reject(err)
        })

        if (heartbeatSceneId) {
          heartbeatTimer = setInterval(() => {
            if (awaitingSince !== null) {
              if (Date.now() - awaitingSince > HEARTBEAT_TIMEOUT_MS) {
                clearInterval(heartbeatTimer)
                req.destroy(new Error('Eventstream heartbeat timed out -- connection appears dead'))
              }
              return
            }
            awaitingSince = Date.now()
            speed = speed === HEARTBEAT_SPEEDS[0] ? HEARTBEAT_SPEEDS[1] : HEARTBEAT_SPEEDS[0]
            fetchV2Resource(bridge.ip, `scene/${heartbeatSceneId}`, bridge.appKey, {
              method: 'PUT',
              body: { speed },
              priority: HEARTBEAT_PRIORITY,
            }).catch(() => {
            })
          }, HEARTBEAT_INTERVAL_MS)
        }
      },
    )
    const connectTimer = setTimeout(() => req.destroy(new Error(`Timed out reaching ${bridge.ip}`)), CONNECT_TIMEOUT_MS)
    req.on('error', (err) => {
      if (heartbeatTimer) clearInterval(heartbeatTimer)
      reject(err)
    })
    req.end()
  })
}

function shouldConnect(bridgeId, loggingEnabled, automations) {
  if (loggingEnabled) return true
  return automations.some(
    (automation) =>
      automation.enabled &&
      effectiveEventstreamTrigger(automation.trigger) !== null &&
      (automation.bridgeId === bridgeId || automation.bridgeId == null),
  )
}

const activeLoops = new Map()

const RECONNECT_BASE_MS = 3000
const RECONNECT_MAX_MS = 30 * 60_000

const GIVE_UP_AFTER_MS = 24 * 60 * 60_000

function createLoopState() {
  return { stopped: false, status: 'connecting', failures: 0, failingSince: null, loggedError: null, wake: null }
}

function waitForWake(state, ms) {
  return new Promise((resolve) => {
    const timer = ms === undefined ? null : setTimeout(resolve, ms)
    state.wake = () => {
      clearTimeout(timer)
      resolve()
    }
  }).finally(() => {
    state.wake = null
  })
}

function stopLoop(bridgeId) {
  const state = activeLoops.get(bridgeId)
  state.stopped = true
  state.wake?.()
  activeLoops.delete(bridgeId)
}

export function resumeEventstream(bridgeId) {
  const state = activeLoops.get(bridgeId)
  if (!state) return
  state.failures = 0
  state.failingSince = null
  state.wake?.()
}

export function eventstreamStatus(bridgeId) {
  return activeLoops.get(bridgeId)?.status ?? 'off'
}

function noteConnected(bridgeId, state) {
  if (state.loggedError) console.log(`[automation-engine] eventstream connected again (bridge ${bridgeId})`)
  state.status = 'connected'
  state.failingSince = null
  state.loggedError = null
}

function noteFailure(bridgeId, state, err) {
  state.status = 'retrying'
  state.failures++
  state.failingSince ??= Date.now()
  if (state.loggedError === err.message) return
  state.loggedError = err.message
  console.error(`[automation-engine] eventstream error (bridge ${bridgeId}), retrying quietly:`, err.message)
}

async function runConnectionLoop(bridgeId, state) {
  for (;;) {
    const bridge = getBridge(bridgeId)
    if (state.stopped || !bridge) return
    try {
      await streamOnce(bridge, {
        onConnected: () => noteConnected(bridgeId, state),
        onHealthy: () => {
          state.failures = 0
        },
      })
      state.failures = 0
      state.status = 'connecting'
    } catch (err) {
      noteFailure(bridgeId, state, err)
    }
    if (state.stopped) return
    if (state.failingSince !== null && Date.now() - state.failingSince >= GIVE_UP_AFTER_MS && isBridgeDown(bridgeId)) {
      state.status = 'paused'
      console.log(`[automation-engine] gave up on bridge ${bridgeId} until it answers again or is reconnected by hand`)
      await waitForWake(state)
      state.status = 'connecting'
      continue
    }
    const delay = state.failures === 0 ? RECONNECT_BASE_MS : Math.min(RECONNECT_BASE_MS * 2 ** (state.failures - 1), RECONNECT_MAX_MS)
    await waitForWake(state, delay)
  }
}

function reconcileConnections() {
  const bridges = listBridges()
  const automations = listAutomations()
  const loggingEnabled = getSetting('eventLoggingEnabled')
  const knownIds = new Set(bridges.map((b) => b.bridgeId))

  for (const bridge of bridges) {
    const wanted = shouldConnect(bridge.bridgeId, loggingEnabled, automations)
    const running = activeLoops.has(bridge.bridgeId)
    if (wanted && !running) {
      const state = createLoopState()
      activeLoops.set(bridge.bridgeId, state)
      void runConnectionLoop(bridge.bridgeId, state)
    } else if (!wanted && running) {
      stopLoop(bridge.bridgeId)
    }
  }

  for (const bridgeId of activeLoops.keys()) {
    if (!knownIds.has(bridgeId)) {
      stopLoop(bridgeId)
    }
  }
}

function seededMinuteJitter(seed, maxMinutes) {
  if (!maxMinutes) return 0
  let hash = 0
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) | 0
  const unit = (Math.abs(hash) % 10000) / 10000
  return Math.round((unit * 2 - 1) * maxMinutes)
}

function resolveTimezone() {
  return getSetting('timezone') || Intl.DateTimeFormat().resolvedOptions().timeZone
}

const tzFormatters = new Map()

function tzParts(date, timeZone) {
  let formatter = tzFormatters.get(timeZone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'long',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
    tzFormatters.set(timeZone, formatter)
  }
  return Object.fromEntries(formatter.formatToParts(date).map((p) => [p.type, p.value]))
}

function minutesOfDayInTz(date, timeZone) {
  const parts = tzParts(date, timeZone)
  return (Number(parts.hour) % 24) * 60 + Number(parts.minute)
}

function nowInTimezone(date, timeZone) {
  const parts = tzParts(date, timeZone)
  return {
    dayName: parts.weekday.toLowerCase(),
    dateStr: `${parts.year}-${parts.month}-${parts.day}`,
    minuteOfDay: (Number(parts.hour) % 24) * 60 + Number(parts.minute),
  }
}

const sunTimesCache = new Map()

function getSunTimesToday(timeZone, dateStr) {
  const cacheKey = `${timeZone}|${dateStr}`
  if (sunTimesCache.has(cacheKey)) return sunTimesCache.get(cacheKey)

  const location = getSetting('homeLocation')
  if (!location) {
    sunTimesCache.set(cacheKey, null)
    return null
  }

  const anchor = new Date(`${dateStr}T12:00:00Z`)
  const times = getSunCalcTimes(anchor, location.lat, location.lon)
  const result =
    times.sunrise && times.sunset
      ? { sunriseMinutes: minutesOfDayInTz(times.sunrise, timeZone), sunsetMinutes: minutesOfDayInTz(times.sunset, timeZone) }
      : null
  sunTimesCache.set(cacheKey, result)
  return result
}

const scheduleLastFiredMinute = new Map()

function hasEndTime(trigger) {
  return Boolean(trigger.endAnchor) || (trigger.endHour !== undefined && trigger.endMinute !== undefined)
}

function resolveEndFireMinute(trigger, timeZone, dateStr) {
  if (trigger.endAnchor) {
    const sunTimes = getSunTimesToday(timeZone, dateStr)
    if (!sunTimes) return null
    const anchorMinutes = trigger.endAnchor === 'sunrise' ? sunTimes.sunriseMinutes : sunTimes.sunsetMinutes
    return (((anchorMinutes + (trigger.endAnchorOffsetMinutes ?? 0)) % 1440) + 1440) % 1440
  }
  return (trigger.endHour ?? 0) * 60 + (trigger.endMinute ?? 0)
}

function trimLightStateForRestore(light) {
  const body = {}
  if (light.on) body.on = { on: light.on.on }
  if (light.dimming?.brightness !== undefined) body.dimming = { brightness: light.dimming.brightness }
  if (light.color_temperature?.mirek_valid && light.color_temperature.mirek != null) {
    body.color_temperature = { mirek: light.color_temperature.mirek }
  } else if (light.color?.xy) {
    body.color = { xy: light.color.xy }
  }
  return body
}

async function resolveActionLightIds(bridge, action) {
  if (action.resourceType === 'light') {
    return action.resourceIds && action.resourceIds.length > 0 ? action.resourceIds : [action.resourceId]
  }
  let groupId
  let groupType
  if (action.resourceType === 'scene') {
    const body = await fetchBodyOrThrow(bridge, `scene/${action.resourceId}`)
    const group = body.data?.[0]?.group
    if (!group) return []
    groupId = group.rid
    groupType = group.rtype
  } else if (action.resourceType === 'grouped_light') {
    const [homes, rooms, zones] = await Promise.all([
      fetchBodyOrThrow(bridge, 'bridge_home'),
      fetchBodyOrThrow(bridge, 'room'),
      fetchBodyOrThrow(bridge, 'zone'),
    ])
    const owner = [...(homes.data ?? []), ...(rooms.data ?? []), ...(zones.data ?? [])].find((g) =>
      (g.services ?? []).some((s) => s.rtype === 'grouped_light' && s.rid === action.resourceId),
    )
    if (!owner) return []
    groupId = owner.id
    groupType = owner.type
  } else {
    return []
  }
  if (groupType === 'bridge_home') {
    const body = await fetchBodyOrThrow(bridge, 'device')
    return (body.data ?? []).flatMap(deviceLightIds)
  }
  if (groupType === 'zone') {
    const body = await fetchBodyOrThrow(bridge, `zone/${groupId}`)
    return (body.data?.[0]?.children ?? []).filter((c) => c.rtype === 'light').map((c) => c.rid)
  }
  const [roomBody, devicesBody] = await Promise.all([
    fetchBodyOrThrow(bridge, `room/${groupId}`),
    fetchBodyOrThrow(bridge, 'device'),
  ])
  const deviceIds = new Set((roomBody.data?.[0]?.children ?? []).filter((c) => c.rtype === 'device').map((c) => c.rid))
  return (devicesBody.data ?? []).filter((d) => deviceIds.has(d.id)).flatMap(deviceLightIds)
}

async function fetchBodyOrThrow(bridge, resourcePath) {
  const { status, body } = await fetchV2Resource(bridge.ip, resourcePath, bridge.appKey)
  if (status >= 400) throw new Error(`bridge answered GET ${resourcePath} with ${status}`)
  return body
}

function deviceLightIds(device) {
  return (device.services ?? []).filter((s) => s.rtype === 'light').map((s) => s.rid)
}

async function captureLightStates(bridge, lightIds) {
  const lights = {}
  for (const lightId of lightIds) {
    try {
      const { status, body } = await fetchV2Resource(bridge.ip, `light/${lightId}`, bridge.appKey)
      if (status < 400 && body.data?.[0]) lights[lightId] = trimLightStateForRestore(body.data[0])
    } catch (err) {
      console.error(`[automation-engine] failed to snapshot light ${lightId} before firing:`, err.message)
    }
  }
  return lights
}

function scheduleTargetBridgeId(automation) {
  return automation.action?.bridgeId ?? automation.bridgeId ?? listBridges()[0]?.bridgeId
}

async function captureSnapshotThenFire(automation, item, bridgeId) {
  const endBehavior = automation.trigger.endBehavior ?? 'revert'
  if (hasEndTime(automation.trigger) && endBehavior === 'revert' && automation.action?.type === 'setState' && bridgeId) {
    try {
      const bridge = getBridge(bridgeId)
      if (bridge) {
        const lightIds = await resolveActionLightIds(bridge, automation.action)
        if (lightIds.length > 0) setScheduleEndSnapshot(automation.id, { bridgeId, lights: await captureLightStates(bridge, lightIds) })
      }
    } catch (err) {
      console.error(`[automation-engine] failed to snapshot state before "${automation.name}":`, err.message)
    }
  }
  fireIfNotCoolingDown(automation, item, bridgeId)
}

async function releaseBeforeEndTimeWrite(bridge, lightIds, automation) {
  if (lightIds.length === 0) return
  const { failures, warnings } = await releaseLights(bridge, lightIds)
  if (warnings.length > 0) console.warn(`[automation-engine] end time of "${automation.name}":`, warnings.join('; '))
  if (failures.length > 0) {
    console.error(`[automation-engine] end time of "${automation.name}" goes ahead despite release failures`)
  }
}

async function revertScheduleSnapshot(automation) {
  try {
    const snapshot = getScheduleEndSnapshot(automation.id)
    if (!snapshot) return
    const bridge = getBridge(snapshot.bridgeId)
    if (!bridge) return
    await releaseBeforeEndTimeWrite(bridge, Object.keys(snapshot.lights ?? {}), automation)
    for (const [lightId, body] of Object.entries(snapshot.lights ?? {})) {
      try {
        const { status, body: respBody } = await fetchV2Resource(bridge.ip, `light/${lightId}`, bridge.appKey, { method: 'PUT', body })
        if (status >= 400) {
          console.error(`[automation-engine] revert PUT for "${automation.name}" light ${lightId} failed: ${status} ${JSON.stringify(respBody)}`)
        }
      } catch (err) {
        console.error(`[automation-engine] revert PUT for "${automation.name}" light ${lightId} threw:`, err.message)
      }
    }
  } catch (err) {
    console.error(`[automation-engine] failed to revert schedule snapshot for "${automation.name}":`, err.message)
  } finally {
    setScheduleEndSnapshot(automation.id, null)
  }
}

async function fadeOffAtEndTime(automation) {
  try {
    if (automation.action?.type !== 'setState') return
    const bridgeId = scheduleTargetBridgeId(automation)
    const bridge = bridgeId && getBridge(bridgeId)
    if (!bridge) return
    const lightIds = await resolveActionLightIds(bridge, automation.action)
    await releaseBeforeEndTimeWrite(bridge, lightIds, automation)
    const durationMs = Math.max(1, automation.trigger.endFadeMinutes ?? 5) * 60_000
    for (const lightId of lightIds) {
      try {
        const { status, body } = await fetchV2Resource(bridge.ip, `light/${lightId}`, bridge.appKey, {
          method: 'PUT',
          body: { on: { on: false }, dynamics: { duration: durationMs } },
        })
        if (status >= 400) {
          console.error(`[automation-engine] fade-off PUT for "${automation.name}" light ${lightId} failed: ${status} ${JSON.stringify(body)}`)
        }
      } catch (err) {
        console.error(`[automation-engine] fade-off PUT for "${automation.name}" light ${lightId} threw:`, err.message)
      }
    }
  } catch (err) {
    console.error(`[automation-engine] failed to fade off for "${automation.name}":`, err.message)
  }
}

function checkScheduleNativeTriggers() {
  const automations = listAutomations().filter((a) => a.enabled && a.trigger.type === 'schedule-native')
  if (automations.length === 0) return

  const now = new Date()
  const timeZone = resolveTimezone()
  const { dayName, dateStr, minuteOfDay } = nowInTimezone(now, timeZone)
  const minuteKey = `${dateStr} ${String(Math.floor(minuteOfDay / 60)).padStart(2, '0')}:${String(minuteOfDay % 60).padStart(2, '0')}`

  for (const automation of automations) {
    const { trigger } = automation

    if (Array.isArray(trigger.recurrenceDays) && trigger.recurrenceDays.includes(dayName)) {
      let targetMinuteOfDay = (trigger.hour ?? 0) * 60 + (trigger.minute ?? 0)
      let skipStart = false
      if (trigger.anchor) {
        const sunTimes = getSunTimesToday(timeZone, dateStr)
        if (!sunTimes) skipStart = true
        else targetMinuteOfDay = (((sunTimes[trigger.anchor === 'sunrise' ? 'sunriseMinutes' : 'sunsetMinutes'] + (trigger.anchorOffsetMinutes ?? 0)) % 1440) + 1440) % 1440
      }

      if (!skipStart) {
        const jitter = seededMinuteJitter(`${automation.id}:${dateStr}`, trigger.jitterMinutes)
        const fireMinuteOfDay = (((targetMinuteOfDay + jitter) % 1440) + 1440) % 1440
        if (fireMinuteOfDay === minuteOfDay && scheduleLastFiredMinute.get(automation.id) !== minuteKey) {
          scheduleLastFiredMinute.set(automation.id, minuteKey)
          const bridgeId = scheduleTargetBridgeId(automation)
          void captureSnapshotThenFire(automation, { firedAt: now.toISOString(), trigger: 'schedule-native' }, bridgeId)
        }
      }
    }

    if (hasEndTime(trigger)) {
      const endMinuteOfDay = resolveEndFireMinute(trigger, timeZone, dateStr)
      const endFiredKey = `${automation.id}:end`
      if (endMinuteOfDay !== null && endMinuteOfDay === minuteOfDay && scheduleLastFiredMinute.get(endFiredKey) !== minuteKey) {
        scheduleLastFiredMinute.set(endFiredKey, minuteKey)
        if ((trigger.endBehavior ?? 'revert') === 'fadeOff') void fadeOffAtEndTime(automation)
        else void revertScheduleSnapshot(automation)
      }
    }
  }
}

async function runScheduleLoop() {
  for (;;) {
    try {
      checkScheduleNativeTriggers()
    } catch (err) {
      console.error('[automation-engine] schedule tick failed:', err.message)
    }
    await sleep(60_000)
  }
}

export async function startAutomationEngine() {
  onBridgeRecovered(resumeEventstream)
  void runScheduleLoop()
  for (;;) {
    reconcileConnections()
    await sleep(5000)
  }
}
