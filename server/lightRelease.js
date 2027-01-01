import { fetchV2Resource, sanitizeIp } from './discovery.js'
import { closeEntertainmentSession, listSessionTargets } from './entertainment.js'
import { clearOneShotScene, listLoopsForBridge, listOneShotRoomIds } from './sceneTicker.js'

const RELEASE_HISTORY_SIZE = 200
const releases = []
let latestSeq = Date.now()

function lightIdsByDeviceId(devices) {
  const result = new Map()
  for (const device of devices) {
    const ids = (device.services ?? []).filter((s) => s.rtype === 'light').map((s) => s.rid)
    if (ids.length > 0) result.set(device.id, ids)
  }
  return result
}

function groupLightIds(group, lightIdsOfDevice) {
  const ids = new Set()
  for (const child of group.children ?? []) {
    if (child.rtype === 'light') ids.add(child.rid)
    else if (child.rtype === 'device') for (const id of lightIdsOfDevice.get(child.rid) ?? []) ids.add(id)
  }
  return ids
}

function lazyGroupMembership(bridge) {
  let promise = null
  return () => {
    promise ??= Promise.all(
      ['room', 'zone', 'device'].map(async (resource) => {
        const response = await fetchV2Resource(bridge.ip, resource, bridge.appKey)
        if (response.status >= 400) throw new Error(`bridge answered GET ${resource} with ${response.status}`)
        return response
      }),
    ).then(([{ body: roomsBody }, { body: zonesBody }, { body: devicesBody }]) => {
      const lightIdsOfDevice = lightIdsByDeviceId(devicesBody.data ?? [])
      const groups = [...(roomsBody.data ?? []), ...(zonesBody.data ?? [])]
      return new Map(groups.map((group) => [group.id, groupLightIds(group, lightIdsOfDevice)]))
    })
    return promise
  }
}

function createReleaseContext(bridge, lightIds, targetId) {
  const wanted = new Set(lightIds)
  const failures = []
  const warnings = []
  return {
    bridge,
    targetId,
    wanted,
    failures,
    warnings,
    membership: lazyGroupMembership(bridge),
    intersects: (ids) => [...ids].some((id) => wanted.has(id)),
    fail: (message) => {
      console.error(`[light-release] ${message}`)
      failures.push(message)
    },
    warn: (message) => {
      console.warn(`[light-release] ${message}`)
      warnings.push(message)
    },
  }
}

async function stopSceneTickers(ctx) {
  const loopsToStop = []
  for (const loop of listLoopsForBridge(ctx.bridge.bridgeId)) {
    if (ctx.targetId && loop.roomId === ctx.targetId) {
      loopsToStop.push(loop)
      continue
    }
    let ids = loop.lightIds
    if (!ids) {
      try {
        ids = (await ctx.membership()).get(loop.roomId) ?? null
      } catch (err) {
        ctx.warn(`couldn't resolve the lights of scene ${loop.sceneId} on ${loop.roomId}: ${err.message}`)
      }
    }
    if (ids && ctx.intersects(ids)) loopsToStop.push(loop)
  }
  const stoppedScenes = []
  await Promise.all(
    loopsToStop.map(async (loop) => {
      const { wasActive, error } = await loop.stop({ reason: 'released', excludeLightIds: [...ctx.wanted] })
      if (wasActive) stoppedScenes.push({ sceneId: loop.sceneId, roomId: loop.roomId })
      if (error) ctx.fail(`stopping scene ${loop.sceneId}'s stream: ${error}`)
    }),
  )
  return { stoppedScenes, touched: loopsToStop.length }
}

async function fetchEntertainmentConfigs(ctx) {
  try {
    const { status, body } = await fetchV2Resource(ctx.bridge.ip, 'entertainment_configuration', ctx.bridge.appKey)
    if (status >= 400) throw new Error(`bridge responded ${status}`)
    return body.data ?? []
  } catch (err) {
    ctx.warn(`couldn't list entertainment areas: ${err.message}`)
    return []
  }
}

function configLightIds(config) {
  return new Set((config.light_services ?? []).map((s) => s.rid))
}

async function stopOwnSessions(ctx, configs) {
  const bridgeIp = sanitizeIp(ctx.bridge.ip)
  const configById = new Map(configs.map((c) => [c.id, c]))
  const stoppedSessions = []
  const ours = listSessionTargets().filter((s) => s.ip && sanitizeIp(s.ip) === bridgeIp)
  await Promise.all(
    ours.map(async (session) => {
      const ids = new Set(session.lightIds ?? [])
      const config = configById.get(session.configId)
      if (config) for (const id of configLightIds(config)) ids.add(id)
      if (!ctx.intersects(ids)) return
      const error = await closeEntertainmentSession(session.configId, { reason: 'released', excludeLightIds: [...ctx.wanted] })
      stoppedSessions.push(session.configId)
      if (error) ctx.fail(`stopping stream on area ${session.configId}: ${error}`)
    }),
  )
  return stoppedSessions
}

async function stopForeignStreams(ctx, configs, stoppedSessions) {
  const stillOurs = new Set(listSessionTargets().map((s) => s.configId))
  const foreign = configs.filter(
    (c) => c.status === 'active' && !stillOurs.has(c.id) && !stoppedSessions.includes(c.id) && ctx.intersects(configLightIds(c)),
  )
  const stopped = []
  await Promise.all(
    foreign.map(async (config) => {
      try {
        const { status, body } = await fetchV2Resource(ctx.bridge.ip, `entertainment_configuration/${config.id}`, ctx.bridge.appKey, {
          method: 'PUT',
          body: { action: 'stop' },
        })
        if (status >= 400 || body?.errors?.length) {
          throw new Error(`bridge responded ${status}: ${JSON.stringify(body?.errors ?? body).slice(0, 300)}`)
        }
        stopped.push(config.id)
      } catch (err) {
        ctx.fail(`stopping area ${config.metadata?.name ?? config.id} streamed by another app: ${err.message}`)
      }
    }),
  )
  return stopped
}

async function clearOneShotRecords(ctx) {
  if (ctx.targetId) clearOneShotScene(ctx.targetId)
  const others = listOneShotRoomIds().filter((roomId) => roomId !== ctx.targetId)
  if (others.length === 0) return
  try {
    const groups = await ctx.membership()
    for (const roomId of others) {
      const ids = groups.get(roomId)
      if (ids && ctx.intersects(ids)) clearOneShotScene(roomId)
    }
  } catch (err) {
    console.error("[light-release] couldn't check one-shot scene records:", err.message)
  }
}

export async function releaseLights(bridge, lightIds, { targetId, mode = 'full' } = {}) {
  const ctx = createReleaseContext(bridge, lightIds, targetId)
  const { stoppedScenes, touched: touchedTickers } = await stopSceneTickers(ctx)
  if (mode === 'tickersOnly') {
    return { seq: latestSeq, stoppedScenes, touchedTickers, stoppedSessions: [], stoppedForeignConfigs: [], failures: ctx.failures, warnings: ctx.warnings }
  }
  const configs = await fetchEntertainmentConfigs(ctx)
  const stoppedSessions = await stopOwnSessions(ctx, configs)
  const stoppedForeignConfigs = await stopForeignStreams(ctx, configs, stoppedSessions)
  await clearOneShotRecords(ctx)

  const seq = ++latestSeq
  releases.push({ seq, lightIds: [...ctx.wanted], lightIdSet: ctx.wanted, at: Date.now() })
  if (releases.length > RELEASE_HISTORY_SIZE) releases.splice(0, releases.length - RELEASE_HISTORY_SIZE)

  return { seq, stoppedScenes, stoppedSessions, stoppedForeignConfigs, failures: ctx.failures, warnings: ctx.warnings }
}

export function isLightReleasedSince(lightId, seq) {
  return releases.some((r) => r.seq > seq && r.lightIdSet.has(lightId))
}

export function listReleasesSince(since) {
  const parsed = Number(since)
  if (since === undefined || since === null || since === '' || !Number.isFinite(parsed)) {
    return { seq: latestSeq, releases: [] }
  }
  return {
    seq: latestSeq,
    releases: releases.filter((r) => r.seq > parsed).map(({ seq, lightIds, at }) => ({ seq, lightIds, at })),
  }
}
