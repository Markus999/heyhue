import { listDevicePositions, type DevicePosition } from '../api/hueDevicePositions'
import { getEntertainmentStreamStatus } from '../api/hueEntertainmentStream'
import { listRooms, type Room } from '../api/hueRooms'
import type { ChannelLightTarget } from './musicSyncEngine'
import {
  getBridgeEntertainmentConfigurations,
  getBridgeEntertainmentServices,
  getBridgeGroups,
  getCurrentBridgeId,
  getDevices,
  updateBridgeEntertainmentConfiguration,
  type BridgeEntertainmentConfiguration,
  type BridgeGroup,
  type BridgeSource,
  type Device,
  type EntertainmentLightPosition,
} from './bridgeSource'
import { categorize } from './deviceCategory'

export const MAX_ENTERTAINMENT_LIGHTS = 10

export interface LightPlacementData {
  rooms: BridgeGroup[]
  devices: Device[]
  lights: MemberOption[]
  deviceIdByLightId: Map<string, string>
  entertainmentServiceIdByLightId: Map<string, string>
  entertainmentSegmentCountByLightId: Map<string, number>
  devicePositions: Map<string, DevicePosition>
  heyHueRooms: Room[]
}

export function resolveRoomDimensionsM(
  deviceId: string,
  rooms: BridgeGroup[],
  heyHueRooms: Pick<Room, 'bridgeRoomId' | 'lengthM' | 'widthM'>[],
): { lengthM: number; widthM: number } | undefined {
  const bridgeRoomId = rooms.find((r) => (r.children ?? []).some((c) => c.rid === deviceId))?.id
  if (!bridgeRoomId) return undefined
  const room = heyHueRooms.find((r) => r.bridgeRoomId === bridgeRoomId)
  return room ? { lengthM: room.lengthM, widthM: room.widthM } : undefined
}

export interface MemberOption {
  id: string
  name: string
}

export function deriveDefaultPosition(
  deviceId: string,
  devicePositions: Map<string, DevicePosition>,
  roomDimensionsM?: { lengthM: number; widthM: number },
): { x: number; y: number; z: number } {
  const pos = devicePositions.get(deviceId)
  if (!pos) return { x: 0, y: 1, z: 0 }
  const { xExtent, zExtent } = roomDimensionsM ? roomAspectExtents(roomDimensionsM.lengthM, roomDimensionsM.widthM) : { xExtent: 1, zExtent: 1 }
  return { x: (pos.x - 0.5) * 2 * xExtent, y: 1, z: (pos.y - 0.5) * 2 * zExtent }
}

export function roomAspectExtents(lengthM: number, widthM: number): { xExtent: number; zExtent: number } {
  const maxDimM = Math.max(lengthM, widthM)
  return maxDimM ? { xExtent: lengthM / maxDimM, zExtent: widthM / maxDimM } : { xExtent: 1, zExtent: 1 }
}

export async function fetchLightPlacementData(source: BridgeSource): Promise<LightPlacementData> {
  const bridgeId = await getCurrentBridgeId(source)
  const [rooms, devices, entertainmentServices, devicePositions, heyHueRooms] = await Promise.all([
    getBridgeGroups(source, 'room'),
    getDevices(source),
    getBridgeEntertainmentServices(source),
    listDevicePositions(),
    bridgeId ? listRooms(bridgeId) : Promise.resolve([]),
  ])

  const entertainmentServiceIdByLightId = new Map<string, string>()
  const entertainmentSegmentCountByLightId = new Map<string, number>()
  for (const service of entertainmentServices) {
    if (!service.renderer_reference) continue
    entertainmentServiceIdByLightId.set(service.renderer_reference.rid, service.id)
    entertainmentSegmentCountByLightId.set(service.renderer_reference.rid, service.segments?.segments.length ?? 1)
  }

  const deviceIdByLightId = new Map<string, string>()
  for (const device of devices) {
    const lightId = device.services?.find((s) => s.rtype === 'light')?.rid
    if (lightId) deviceIdByLightId.set(lightId, device.id)
  }

  const lights: MemberOption[] = devices
    .filter((d) => categorize(d) === 'lights')
    .map((d) => ({ id: d.services?.find((s) => s.rtype === 'light')?.rid, name: d.metadata?.name ?? d.id }))
    .filter((l): l is MemberOption => Boolean(l.id) && entertainmentServiceIdByLightId.has(l.id as string))

  return {
    rooms,
    devices,
    lights,
    deviceIdByLightId,
    entertainmentServiceIdByLightId,
    entertainmentSegmentCountByLightId,
    devicePositions: new Map(devicePositions.map((p) => [p.deviceId, p])),
    heyHueRooms,
  }
}

export function getChannelLightTargets(
  config: BridgeEntertainmentConfiguration,
  entertainmentServiceIdByLightId?: Map<string, string>,
): ChannelLightTarget[] {
  const lightIdByServiceId = entertainmentServiceIdByLightId
    ? new Map(Array.from(entertainmentServiceIdByLightId.entries()).map(([lightId, serviceId]) => [serviceId, lightId]))
    : null
  const locationByServiceId = new Map(
    (config.locations?.service_locations ?? []).map((loc) => [loc.service.rid, loc.positions?.[0]]),
  )

  return (config.channels ?? []).map((channel) => {
    const serviceRids = [...new Set((channel.members ?? []).map((m) => m.service.rid))]
    const lightIds = [
      ...new Set(serviceRids.map((rid) => lightIdByServiceId?.get(rid)).filter((id): id is string => Boolean(id))),
    ]
    const position = serviceRids.length === 1 ? (locationByServiceId.get(serviceRids[0]) ?? channel.position) : channel.position
    return {
      channelId: channel.channel_id,
      lightId: lightIds[0] ?? null,
      lightIds,
      position,
    }
  })
}

export function clampCoordinate(v: number): number {
  return Math.max(-1, Math.min(1, v))
}

export function resolvePositions(base: { x: number; y: number; z: number }, split: boolean): { x: number; y: number; z: number }[] {
  if (!split) return [base]
  return [
    { ...base, x: clampCoordinate(base.x - 0.15) },
    { ...base, x: clampCoordinate(base.x + 0.15) },
  ]
}

export async function syncEntertainmentPositionsForDevice(source: BridgeSource, deviceId: string, x: number, y: number): Promise<void> {
  try {
    const bridgeId = await getCurrentBridgeId(source)
    const [entertainmentServices, devices, configs, rooms, heyHueRooms, devicePositions] = await Promise.all([
      getBridgeEntertainmentServices(source),
      getDevices(source),
      getBridgeEntertainmentConfigurations(source),
      getBridgeGroups(source, 'room'),
      bridgeId ? listRooms(bridgeId) : Promise.resolve([]),
      listDevicePositions(),
    ])
    const device = devices.find((d) => d.id === deviceId)
    const lightId = device?.services?.find((s) => s.rtype === 'light')?.rid
    if (!lightId) return
    const entertainmentServiceId = entertainmentServices.find((s) => s.renderer_reference?.rid === lightId)?.id
    if (!entertainmentServiceId) return

    const lightIdByEntertainmentServiceId = new Map(entertainmentServices.map((s) => [s.id, s.renderer_reference?.rid]))
    const deviceIdByLightId = new Map<string, string>()
    for (const d of devices) {
      const lid = d.services?.find((s) => s.rtype === 'light')?.rid
      if (lid) deviceIdByLightId.set(lid, d.id)
    }
    const siblingDevicePositions = new Map(devicePositions.map((p) => [p.deviceId, p]))

    const resolveFreshPosition = (forDeviceId: string, overrideXY?: { x: number; y: number }) => {
      const roomDimensionsM = resolveRoomDimensionsM(forDeviceId, rooms, heyHueRooms)
      const positionsSource = overrideXY
        ? new Map([[forDeviceId, { deviceId: forDeviceId, x: overrideXY.x, y: overrideXY.y, z: null, updatedAt: Date.now() }]])
        : siblingDevicePositions
      return deriveDefaultPosition(forDeviceId, positionsSource, roomDimensionsM)
    }

    for (const config of configs) {
      const locations = config.locations?.service_locations ?? []
      const ownLocation = locations.find((loc) => loc.service.rid === entertainmentServiceId)
      if (!ownLocation) continue
      const positions: EntertainmentLightPosition[] = locations.map((loc) => {
        if (loc.service.rid === entertainmentServiceId) {
          const split = (loc.positions?.length ?? 0) >= 2
          return { entertainmentServiceId, positions: resolvePositions(resolveFreshPosition(deviceId, { x, y }), split) }
        }
        const siblingLightId = lightIdByEntertainmentServiceId.get(loc.service.rid)
        const siblingDeviceId = siblingLightId ? deviceIdByLightId.get(siblingLightId) : undefined
        if (!siblingDeviceId || !siblingDevicePositions.has(siblingDeviceId)) {
          return { entertainmentServiceId: loc.service.rid, positions: loc.positions ?? [{ x: 0, y: 1, z: 0 }] }
        }
        const split = (loc.positions?.length ?? 0) >= 2
        return { entertainmentServiceId: loc.service.rid, positions: resolvePositions(resolveFreshPosition(siblingDeviceId), split) }
      })
      if (await getEntertainmentStreamStatus(config.id)) continue
      await updateBridgeEntertainmentConfiguration(source, config.id, { positions })
    }
  } catch (err) {
    console.error(`Failed to sync entertainment position for device ${deviceId}:`, err)
  }
}

export function hasKnownPosition(lightId: string, data: LightPlacementData): boolean {
  const deviceId = data.deviceIdByLightId.get(lightId)
  return Boolean(deviceId && data.devicePositions.has(deviceId))
}
