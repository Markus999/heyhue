import { getBridge, getHeyHueScene, getRoomByBridgeRoomId, getSceneOverride, listDevicePositions } from './db.js'
import { BACKGROUND_MUTATION_PRIORITY, fetchV2Resource } from './discovery.js'
import { closeEntertainmentSession, isStreaming, SEND_INTERVAL_MS } from './entertainment.js'
import {
  applyOverrides,
  applySceneBrightness,
  buildRoomSelectorContext,
  resolveSceneRules,
  resolveSceneRulesTicked,
  rgbToApproximateMirek,
  rgbToXy,
  speedToTickIntervalMs,
} from './sceneEngine.js'
import { pushSceneStreamTick, setupSceneStream } from './sceneEntertainment.js'
import { broadcastEntertainmentPreview } from './entertainmentPreviewBroadcast.js'

const DEFAULT_SPEED = 0.5

const TOPOLOGY_REFRESH_MS = 30_000

const activeLoops = new Map()

const stoppingLoops = new Set()

const oneShotByRoom = new Map()

export function recordOneShotScene(roomId, sceneId) {
  oneShotByRoom.set(roomId, { sceneId, appliedAt: Date.now() })
}

export function clearOneShotScene(roomId) {
  oneShotByRoom.delete(roomId)
}

export function listOneShotRoomIds() {
  return [...oneShotByRoom.keys()]
}

const DYNAMIC_EFFECT_TYPES = new Set(['blink', 'alternating', 'sparkle', 'colorLoop', 'gradientLoop', 'pulse'])

function sceneIsDynamic(rules) {
  return (rules ?? []).some(
    (rule) =>
      DYNAMIC_EFFECT_TYPES.has(rule.effect?.type) ||
      (Array.isArray(rule.modifiers) && rule.modifiers.length > 0) ||
      rule.selector?.type === 'rotator',
  )
}

function storedSceneIsDynamic(sceneId) {
  const rules = getHeyHueScene(sceneId)?.content?.rules
  return sceneIsDynamic(Array.isArray(rules) ? rules : [])
}

const FAST_STREAM_TICK_MS = SEND_INTERVAL_MS

const PREVIEW_BROADCAST_THROTTLE_MS = 120

function resolveStreamableActions(loop, sceneId, roomId) {
  if (!loop.context) return null
  const scene = getHeyHueScene(sceneId)
  if (!scene) return null
  const rules = Array.isArray(scene.content?.rules) ? scene.content.rules : []
  const elapsedMs = Date.now() - loop.startedAt
  const baseline = applySceneBrightness(resolveSceneRules(rules, loop.context, elapsedMs), scene.content?.brightness ?? 100)
  const overrides = getSceneOverride(sceneId, roomId) ?? {}
  const actions = applyOverrides(baseline, overrides)
  return actions.filter((a) => !a.gradientPoints && loop.channelIdByLightId.has(a.id))
}

function startFastStreamLoop(loop, sceneId, roomId) {
  if (loop.fastStreamTimerId) return
  let lastPreviewBroadcastAt = 0
  loop.fastStreamTimerId = setInterval(() => {
    if (loop.stopped || !loop.configId || !isStreaming(loop.configId)) return
    try {
      const streamable = resolveStreamableActions(loop, sceneId, roomId)
      if (!streamable || streamable.length === 0) return
      pushSceneStreamTick(loop.configId, loop.channelIdByLightId, new Map(streamable.map((a) => [a.id, a])))
      const now = Date.now()
      if (now - lastPreviewBroadcastAt >= PREVIEW_BROADCAST_THROTTLE_MS) {
        lastPreviewBroadcastAt = now
        broadcastEntertainmentPreview(
          streamable.map((a) => {
            const [x, y] = rgbToXy(a.color.r, a.color.g, a.color.b)
            return { lightId: a.id, x, y, brightness: (a.on ?? true) ? a.brightness : 0 }
          }),
        )
      }
    } catch (err) {
      console.error(`[scene-ticker] fast stream tick failed (scene ${sceneId}, room ${roomId}):`, err.message)
    }
  }, FAST_STREAM_TICK_MS)
}

function stopFastStreamLoop(loop) {
  if (loop.fastStreamTimerId) {
    clearInterval(loop.fastStreamTimerId)
    loop.fastStreamTimerId = null
  }
}

function keyOf(sceneId, roomId) {
  return `${sceneId}:${roomId}`
}

export function isSceneActive(sceneId, roomId) {
  return activeLoops.has(keyOf(sceneId, roomId))
}

export function listActiveScenes() {
  return [...activeLoops.values()].map(({ sceneId, roomId, bridgeId, startedAt, targetType }) => ({ sceneId, roomId, bridgeId, startedAt, targetType }))
}

export function activeSceneForTarget(targetId) {
  for (const loop of activeLoops.values()) {
    if (loop.roomId === targetId) return { sceneId: loop.sceneId, mode: 'ticking', appliedAt: loop.startedAt }
  }
  const oneShot = oneShotByRoom.get(targetId)
  if (oneShot) return { sceneId: oneShot.sceneId, mode: 'oneShot', appliedAt: oneShot.appliedAt }
  return { sceneId: null, mode: null, appliedAt: null }
}

export function listLoopsForBridge(bridgeId) {
  const result = []
  for (const loop of [...activeLoops.values(), ...stoppingLoops]) {
    if (loop.bridgeId !== bridgeId) continue
    const ids = new Set()
    for (const r of loop.context ?? []) if (r.resourceType === 'light') ids.add(r.id)
    for (const id of loop.channelIdByLightId?.keys() ?? []) ids.add(id)
    result.push({
      sceneId: loop.sceneId,
      roomId: loop.roomId,
      targetType: loop.targetType,
      lightIds: ids.size > 0 ? ids : null,
      stop: (closeOptions) => stopTrackedLoop(loop, closeOptions),
    })
  }
  return result
}

async function fetchTopology(bridge, targetId, targetType) {
  const [{ body: targetBody }, { body: devicesBody }, { body: lightsBody }, { body: entertainmentBody }] = await Promise.all([
    fetchV2Resource(bridge.ip, `${targetType}/${targetId}`, bridge.appKey),
    fetchV2Resource(bridge.ip, 'device', bridge.appKey),
    fetchV2Resource(bridge.ip, 'light', bridge.appKey),
    fetchV2Resource(bridge.ip, 'entertainment', bridge.appKey),
  ])
  const target = targetBody.data?.[0]
  if (!target) return null
  const roomHeightM = targetType === 'room' ? (getRoomByBridgeRoomId(targetId)?.heightM ?? 2) : undefined
  return buildRoomSelectorContext(
    target,
    devicesBody.data ?? [],
    lightsBody.data ?? [],
    listDevicePositions(),
    entertainmentBody.data ?? [],
    roomHeightM,
  )
}

async function tick(sceneId, roomId, bridgeId) {
  const loop = activeLoops.get(keyOf(sceneId, roomId))
  if (!loop) return
  try {
    const bridge = getBridge(bridgeId)
    if (!bridge) return
    const scene = getHeyHueScene(sceneId)
    if (!scene) {
      void deactivateScene(sceneId, roomId)
      return
    }
    const rules = Array.isArray(scene.content?.rules) ? scene.content.rules : []

    const now = Date.now()
    if (!loop.context || now - loop.contextFetchedAt >= TOPOLOGY_REFRESH_MS) {
      const context = await fetchTopology(bridge, roomId, loop.targetType)
      if (!context) {
        void deactivateScene(sceneId, roomId)
        return
      }
      loop.context = context
      loop.contextFetchedAt = now
    }

    const elapsedMs = now - loop.startedAt
    const baseline = applySceneBrightness(
      resolveSceneRulesTicked(rules, loop.context, elapsedMs, loop.rotatorCursors),
      scene.content?.brightness ?? 100,
    )
    const overrides = getSceneOverride(sceneId, roomId) ?? {}
    const actions = applyOverrides(baseline, overrides)
    const capabilitiesById = new Map(loop.context.map((r) => [r.id, r.capabilities]))

    if (loop.streamingMode === 'dtls' && loop.configId && !isStreaming(loop.configId)) {
      console.error(`[scene-ticker] streaming died mid-session (scene ${sceneId}, room ${roomId}), stopping -- 'dtls' mode refuses to fall back to REST`)
      void deactivateScene(sceneId, roomId)
      return
    }

    let restActions = actions
    if (loop.channelIdByLightId && loop.configId && isStreaming(loop.configId)) {
      const streamable = actions.filter((a) => !a.gradientPoints && loop.channelIdByLightId.has(a.id))
      if (streamable.length > 0) {
        const streamedIds = new Set(streamable.map((a) => a.id))
        pushSceneStreamTick(loop.configId, loop.channelIdByLightId, new Map(streamable.map((a) => [a.id, a])))
        broadcastEntertainmentPreview(
          streamable.map((a) => {
            const [x, y] = rgbToXy(a.color.r, a.color.g, a.color.b)
            return { lightId: a.id, x, y, brightness: (a.on ?? true) ? a.brightness : 0 }
          }),
        )
        restActions = actions.filter((a) => !streamedIds.has(a.id))
      }
    }

    await Promise.all(
      restActions.map(async (action) => {
        const capabilities = capabilitiesById.get(action.id)
        const body = { on: { on: action.on ?? true } }
        if (capabilities?.has('dimming')) body.dimming = { brightness: action.brightness }
        if (action.gradientPoints) {
          body.gradient = {
            points: action.gradientPoints.map((p) => {
              const [px, py] = rgbToXy(p.color.r, p.color.g, p.color.b)
              return { color: { xy: { x: px, y: py } } }
            }),
            mode: action.gradientMode,
          }
        } else if (capabilities?.has('color')) {
          const [x, y] = rgbToXy(action.color.r, action.color.g, action.color.b)
          body.color = { xy: { x, y } }
        } else if (capabilities?.has('colorTemperature')) {
          body.color_temperature = { mirek: rgbToApproximateMirek(action.color.r, action.color.g, action.color.b) }
        }
        try {
          const { status, body: responseBody } = await fetchV2Resource(bridge.ip, `light/${action.id}`, bridge.appKey, {
            method: 'PUT',
            body,
            priority: BACKGROUND_MUTATION_PRIORITY,
          })
          if (status >= 400) {
            console.error(`[scene-ticker] PUT light ${action.id} failed (scene ${sceneId}, room ${roomId}): ${status} ${JSON.stringify(responseBody)}`)
          }
        } catch (err) {
          console.error(`[scene-ticker] PUT light ${action.id} threw (scene ${sceneId}, room ${roomId}):`, err.message)
        }
      }),
    )
  } catch (err) {
    console.error(`[scene-ticker] tick failed (scene ${sceneId}, room ${roomId}):`, err.message)
  }
}

export async function activateScene(sceneId, roomId, bridgeId, targetType = 'room') {
  const k = keyOf(sceneId, roomId)
  const existing = activeLoops.get(k)
  oneShotByRoom.delete(roomId)
  const scene = getHeyHueScene(sceneId)
  const speed = typeof scene?.content?.speed === 'number' ? scene.content.speed : DEFAULT_SPEED
  const streamingMode = scene?.content?.streamingMode
  const intervalMs = speedToTickIntervalMs(speed)
  const startedAt = Date.now()
  const loop = {
    stopped: false,
    timeoutId: null,
    startedAt,
    bridgeId,
    sceneId,
    roomId,
    targetType,
    streamingMode,
    context: null,
    contextFetchedAt: 0,
    configId: null,
    channelIdByLightId: null,
    streamSetupPromise: null,
    fastStreamTimerId: null,
    rotatorCursors: new Map(),
    tickPromise: null,
    streamSetupReachedBridge: false,
    pendingClose: null,
    stopPromise: null,
    closeOptions: { reason: undefined, excludeLightIds: new Set() },
  }
  activeLoops.set(k, loop)
  if (existing) void stopLoop(existing, { excludeLightIds: [...(existing.channelIdByLightId?.keys() ?? [])] })
  await Promise.all([...stoppingLoops].filter((l) => keyOf(l.sceneId, l.roomId) === k).map((l) => l.stopPromise))
  if (loop.stopped) return { ok: true }

  const bridge = getBridge(bridgeId)
  const isCancelled = () => loop.stopped
  const onReachingBridge = () => {
    loop.streamSetupReachedBridge = true
  }
  const rulesAtStart = Array.isArray(scene?.content?.rules) ? scene.content.rules : []
  if (streamingMode === 'rest' || !sceneIsDynamic(rulesAtStart)) {
  } else if (streamingMode === 'dtls' && bridge) {
    const setup = setupSceneStream(bridge, roomId, targetType, isCancelled, onReachingBridge).then(async (area) => {
      if (loop.stopped) {
        if (area) await closeEntertainmentSession(area.configId, loop.closeOptions)
        return
      }
      if (!area) throw new Error('No streamable (entertainment-capable) lights in this room/zone')
      if (!storedSceneIsDynamic(sceneId)) {
        await closeEntertainmentSession(area.configId, { excludeLightIds: [...area.channelIdByLightId.keys()] })
        return
      }
      loop.configId = area.configId
      loop.channelIdByLightId = area.channelIdByLightId
      startFastStreamLoop(loop, sceneId, roomId)
    })
    loop.streamSetupPromise = setup.catch(() => {})
    try {
      await setup
    } catch (err) {
      if (activeLoops.get(k) === loop) activeLoops.delete(k)
      return { ok: false, error: err.message }
    }
    if (loop.stopped) return { ok: true }
  } else if (bridge) {
    loop.streamSetupPromise = setupSceneStream(bridge, roomId, targetType, isCancelled, onReachingBridge)
      .then(async (area) => {
        if (!area) return
        if (loop.stopped) {
          await closeEntertainmentSession(area.configId, loop.closeOptions)
          return
        }
        if (!storedSceneIsDynamic(sceneId)) {
          await closeEntertainmentSession(area.configId, { excludeLightIds: [...area.channelIdByLightId.keys()] })
          return
        }
        loop.configId = area.configId
        loop.channelIdByLightId = area.channelIdByLightId
        startFastStreamLoop(loop, sceneId, roomId)
      })
      .catch((err) => {
        console.error(`[scene-ticker] DTLS setup failed (scene ${sceneId}, room ${roomId}):`, err.message)
      })
  }

  const runAndReschedule = async () => {
    if (loop.stopped) return
    loop.tickPromise = tick(sceneId, roomId, bridgeId)
    await loop.tickPromise
    loop.tickPromise = null
    if (loop.stopped) return
    if (!storedSceneIsDynamic(sceneId)) {
      stopFastStreamLoop(loop)
      const configId = loop.configId
      loop.configId = null
      if (!configId) return
      loop.pendingClose = closeEntertainmentSession(configId, { excludeLightIds: [...(loop.channelIdByLightId?.keys() ?? [])] })
      await loop.pendingClose
      if (loop.stopped) return
      loop.tickPromise = tick(sceneId, roomId, bridgeId)
      await loop.tickPromise
      loop.tickPromise = null
      return
    }
    loop.timeoutId = setTimeout(() => void runAndReschedule(), intervalMs)
  }
  void runAndReschedule()
  return { ok: true }
}

function stopLoop(loop, { reason, excludeLightIds } = {}) {
  if (reason) loop.closeOptions.reason = reason
  for (const id of excludeLightIds ?? []) loop.closeOptions.excludeLightIds.add(id)
  if (loop.stopPromise) return loop.stopPromise
  loop.stopped = true
  if (loop.timeoutId) clearTimeout(loop.timeoutId)
  stopFastStreamLoop(loop)
  stoppingLoops.add(loop)
  loop.stopPromise = Promise.all([
    loop.configId ? closeEntertainmentSession(loop.configId, loop.closeOptions) : null,
    loop.streamSetupReachedBridge ? loop.streamSetupPromise : null,
    loop.pendingClose,
    loop.tickPromise,
  ])
    .then(([closeError]) => closeError ?? null)
    .finally(() => stoppingLoops.delete(loop))
  return loop.stopPromise
}

async function stopTrackedLoop(loop, closeOptions) {
  const k = keyOf(loop.sceneId, loop.roomId)
  const wasActive = activeLoops.get(k) === loop
  if (wasActive) activeLoops.delete(k)
  const error = await stopLoop(loop, closeOptions)
  return { wasActive, error }
}

export async function deactivateScene(sceneId, roomId, closeOptions = {}) {
  const k = keyOf(sceneId, roomId)
  const loops = [...stoppingLoops].filter((l) => keyOf(l.sceneId, l.roomId) === k)
  const active = activeLoops.get(k)
  if (active) loops.push(active)
  const results = await Promise.all(loops.map((loop) => stopTrackedLoop(loop, closeOptions)))
  return {
    wasActive: results.some((r) => r.wasActive),
    error: results.find((r) => r.error)?.error ?? null,
  }
}

export async function stopAllSceneTickers() {
  const pendingSetups = [...stoppingLoops].map((loop) => loop.stopPromise)
  for (const loop of activeLoops.values()) {
    loop.stopped = true
    if (loop.timeoutId) clearTimeout(loop.timeoutId)
    stopFastStreamLoop(loop)
    if (loop.streamSetupPromise) pendingSetups.push(loop.streamSetupPromise)
    if (loop.pendingClose) pendingSetups.push(loop.pendingClose)
  }
  activeLoops.clear()
  await Promise.allSettled(pendingSetups)
}
