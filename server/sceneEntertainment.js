import { fetchV2Resource, sanitizeIp } from './discovery.js'
import { getRoomByBridgeRoomId, listDevicePositions } from './db.js'
import {
  closeEntertainmentSession,
  isStreaming,
  listSessions,
  setEntertainmentChannels,
  startEntertainmentStream,
  waitForPendingClose,
} from './entertainment.js'

function deriveDefaultPosition(deviceId, devicePositionsByDeviceId, roomDimensionsM) {
  const pos = deviceId ? devicePositionsByDeviceId.get(deviceId) : undefined
  if (!pos) return { x: 0, y: 1, z: 0 }
  const maxDimM = roomDimensionsM ? Math.max(roomDimensionsM.lengthM, roomDimensionsM.widthM) : 0
  const xScale = maxDimM ? roomDimensionsM.lengthM / maxDimM : 1
  const zScale = maxDimM ? roomDimensionsM.widthM / maxDimM : 1
  return { x: (pos.x - 0.5) * 2 * xScale, y: 1, z: (pos.y - 0.5) * 2 * zScale }
}

const SCENE_AREA_NAME_PREFIX = 'HeyHue: '
const SCENE_AREA_TYPE = 'other'

function isSceneOwnedArea(config) {
  return config.configuration_type === SCENE_AREA_TYPE && (config.metadata?.name ?? '').startsWith(SCENE_AREA_NAME_PREFIX)
}

async function ensureAreaForRoom(bridge, targetId, targetType) {
  const [{ body: targetBody }, { body: devicesBody }, { body: entertainmentBody }, { body: configsBody }] = await Promise.all([
    fetchV2Resource(bridge.ip, `${targetType}/${targetId}`, bridge.appKey),
    fetchV2Resource(bridge.ip, 'device', bridge.appKey),
    fetchV2Resource(bridge.ip, 'entertainment', bridge.appKey),
    fetchV2Resource(bridge.ip, 'entertainment_configuration', bridge.appKey),
  ])
  const target = targetBody.data?.[0]
  if (!target) return null

  const deviceIds = new Set((target.children ?? []).filter((c) => c.rtype === 'device').map((c) => c.rid))
  const serviceIdByLightId = new Map()
  for (const service of entertainmentBody.data ?? []) {
    if (service.renderer && service.renderer_reference) serviceIdByLightId.set(service.renderer_reference.rid, service.id)
  }

  const roomLightIds = []
  const deviceIdByLightId = new Map()
  for (const device of devicesBody.data ?? []) {
    if (!deviceIds.has(device.id)) continue
    const lightId = device.services?.find((s) => s.rtype === 'light')?.rid
    if (lightId && serviceIdByLightId.has(lightId)) {
      roomLightIds.push(lightId)
      deviceIdByLightId.set(lightId, device.id)
    }
  }
  if (roomLightIds.length === 0) return null

  const roomLightIdSet = new Set(roomLightIds)
  const areaName = `${SCENE_AREA_NAME_PREFIX}${target.metadata?.name ?? target.id}`
  const reusableAreas = (configsBody.data ?? []).filter((c) => {
    if (!isSceneOwnedArea(c)) return false
    const memberIds = (c.light_services ?? []).map((s) => s.rid)
    return memberIds.length === roomLightIdSet.size && memberIds.every((id) => roomLightIdSet.has(id))
  })
  const existing = reusableAreas.find((c) => c.metadata.name === areaName) ?? reusableAreas[0]

  let configId
  let channels
  if (existing) {
    configId = existing.id
    channels = existing.channels ?? []
  } else {
    const devicePositionsByDeviceId = new Map(listDevicePositions().map((p) => [p.deviceId, p]))
    const heyHueRoom = targetType === 'room' ? getRoomByBridgeRoomId(targetId) : undefined
    const roomDimensionsM = heyHueRoom ? { lengthM: heyHueRoom.lengthM, widthM: heyHueRoom.widthM } : undefined
    const createResult = await fetchV2Resource(bridge.ip, 'entertainment_configuration', bridge.appKey, {
      method: 'POST',
      body: {
        metadata: { name: areaName },
        configuration_type: SCENE_AREA_TYPE,
        locations: {
          service_locations: roomLightIds.map((lightId) => ({
            service: { rid: serviceIdByLightId.get(lightId), rtype: 'entertainment' },
            positions: [deriveDefaultPosition(deviceIdByLightId.get(lightId), devicePositionsByDeviceId, roomDimensionsM)],
          })),
        },
      },
    })
    configId = createResult.body.data?.[0]?.rid
    if (!configId) throw new Error('Bridge did not return an entertainment_configuration id')
    const refetched = await fetchV2Resource(bridge.ip, `entertainment_configuration/${configId}`, bridge.appKey)
    channels = refetched.body.data?.[0]?.channels ?? []
  }

  const lightIdByServiceId = new Map([...serviceIdByLightId.entries()].map(([lightId, serviceId]) => [serviceId, lightId]))
  const channelIdByLightId = new Map()
  for (const channel of channels) {
    for (const member of channel.members ?? []) {
      const lightId = lightIdByServiceId.get(member.service.rid)
      if (lightId) channelIdByLightId.set(lightId, channel.channel_id)
    }
  }

  return { configId, channelIdByLightId }
}

async function startSceneStream(bridge, configId, lightIds, isCancelled, onReachingBridge) {
  if (!bridge.clientKey || isCancelled()) return false
  onReachingBridge()
  await Promise.all(
    listSessions()
      .filter((session) => session.ip === sanitizeIp(bridge.ip) && session.configId !== configId)
      .map((session) => closeEntertainmentSession(session.configId, { reason: 'released', excludeLightIds: lightIds })),
  )
  await waitForPendingClose(configId)
  if (isCancelled()) return false
  await fetchV2Resource(bridge.ip, `entertainment_configuration/${configId}`, bridge.appKey, { method: 'PUT', body: { action: 'start' } })
  await startEntertainmentStream({ ip: bridge.ip, appKey: bridge.appKey, clientKey: bridge.clientKey, configId, lightIds, source: 'scene' })
  return true
}

let setupChain = Promise.resolve()

export function setupSceneStream(bridge, targetId, targetType, isCancelled = () => false, onReachingBridge = () => {}) {
  const run = async () => {
    if (isCancelled()) return null
    const area = await ensureAreaForRoom(bridge, targetId, targetType)
    if (!area) return null
    const started = await startSceneStream(bridge, area.configId, [...area.channelIdByLightId.keys()], isCancelled, onReachingBridge)
    return started ? area : null
  }
  const result = setupChain.then(run, run)
  setupChain = result.then(
    () => {},
    () => {},
  )
  return result
}

export function pushSceneStreamTick(configId, channelIdByLightId, actionsByLightId) {
  if (!isStreaming(configId)) return
  const channels = []
  for (const [lightId, channelId] of channelIdByLightId) {
    const action = actionsByLightId.get(lightId)
    if (!action) continue
    const scale = (action.on ?? true) ? Math.max(0, Math.min(1, action.brightness / 100)) : 0
    channels.push({ channelId, r: Math.round(action.color.r * scale), g: Math.round(action.color.g * scale), b: Math.round(action.color.b * scale) })
  }
  if (channels.length > 0) setEntertainmentChannels(configId, channels)
}
