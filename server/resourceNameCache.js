import { getBridge } from './db.js'
import { fetchV2Resource } from './discovery.js'

const CACHE_TTL_MS = 5 * 60 * 1000

const cacheByBridgeId = new Map()
const refreshesInFlight = new Set()

function buildCache(devicesData, roomsData, zonesData) {
  const rooms = new Map()
  const roomNameByDeviceId = new Map()
  for (const room of roomsData) {
    const name = room.metadata?.name
    if (!name) continue
    rooms.set(room.id, name)
    for (const child of room.children ?? []) {
      if (child.rtype === 'device') roomNameByDeviceId.set(child.rid, name)
    }
  }
  const zones = new Map()
  for (const zone of zonesData) {
    if (zone.metadata?.name) zones.set(zone.id, zone.metadata.name)
  }
  const devices = new Map()
  for (const device of devicesData) {
    const name = device.metadata?.name
    if (!name) continue
    devices.set(device.id, { name, roomName: roomNameByDeviceId.get(device.id) })
  }
  return { devices, rooms, zones, fetchedAt: Date.now() }
}

function refreshCache(bridgeId) {
  if (refreshesInFlight.has(bridgeId)) return
  refreshesInFlight.add(bridgeId)
  void (async () => {
    try {
      const bridge = getBridge(bridgeId)
      if (!bridge) return
      const [devicesRes, roomsRes, zonesRes] = await Promise.all([
        fetchV2Resource(bridge.ip, 'device', bridge.appKey),
        fetchV2Resource(bridge.ip, 'room', bridge.appKey),
        fetchV2Resource(bridge.ip, 'zone', bridge.appKey),
      ])
      if (devicesRes.status >= 400 || roomsRes.status >= 400 || zonesRes.status >= 400) return
      cacheByBridgeId.set(bridgeId, buildCache(devicesRes.body?.data ?? [], roomsRes.body?.data ?? [], zonesRes.body?.data ?? []))
    } catch (err) {
      console.error(`[resource-name-cache] refresh failed for bridge ${bridgeId}:`, err.message)
    } finally {
      refreshesInFlight.delete(bridgeId)
    }
  })()
}

export function resolveOwner(bridgeId, owner) {
  if (!owner?.rid || !owner?.rtype) return {}
  const cache = cacheByBridgeId.get(bridgeId)
  if (!cache || Date.now() - cache.fetchedAt > CACHE_TTL_MS) refreshCache(bridgeId)
  if (!cache) return {}
  if (owner.rtype === 'device') {
    const device = cache.devices.get(owner.rid)
    if (!device) return {}
    return device.roomName ? { deviceName: device.name, roomName: device.roomName } : { deviceName: device.name }
  }
  if (owner.rtype === 'room') {
    const name = cache.rooms.get(owner.rid)
    return name ? { roomName: name } : {}
  }
  if (owner.rtype === 'zone') {
    const name = cache.zones.get(owner.rid)
    return name ? { zoneName: name } : {}
  }
  if (owner.rtype === 'bridge_home') return { roomName: 'All lamps' }
  return {}
}
