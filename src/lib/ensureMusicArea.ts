import { getEntertainmentSessions, stopEntertainmentStream } from '../api/hueEntertainmentStream'
import {
  createBridgeEntertainmentConfiguration,
  getBridgeEntertainmentConfigurations,
  type BridgeEntertainmentConfiguration,
  type BridgeSource,
  type EntertainmentLightPosition,
} from './bridgeSource'
import { deriveDefaultPosition, fetchLightPlacementData, resolveRoomDimensionsM } from './entertainmentPlacement'

function sameMembers(config: BridgeEntertainmentConfiguration, wanted: Set<string>): boolean {
  const memberIds = (config.light_services ?? []).map((s) => s.rid)
  return memberIds.length === wanted.size && memberIds.every((id) => wanted.has(id))
}

export type MusicAreaResolution =
  | { status: 'found'; config: BridgeEntertainmentConfiguration }
  | { status: 'ambiguous'; count: number }

export async function resolveMusicArea(source: BridgeSource): Promise<MusicAreaResolution> {
  const configs = await getBridgeEntertainmentConfigurations(source)
  const musicConfigs = configs.filter((c) => c.configuration_type === 'music')
  if (musicConfigs.length === 1) return { status: 'found', config: musicConfigs[0] }
  return { status: 'ambiguous', count: musicConfigs.length }
}

export async function ensureMusicAreaForLights(source: BridgeSource, lightIds: string[]): Promise<string> {
  const wanted = new Set(lightIds)
  const configs = await getBridgeEntertainmentConfigurations(source)

  const exactMusic = configs.find((c) => c.configuration_type === 'music' && sameMembers(c, wanted))
  if (exactMusic) return exactMusic.id

  const exactOtherType = configs.find((c) => c.configuration_type !== 'music' && sameMembers(c, wanted))
  if (exactOtherType) {
    const sessions = await getEntertainmentSessions()
    if (sessions.some((s) => s.configId === exactOtherType.id)) await stopEntertainmentStream(exactOtherType.id)
  }

  const placementData = await fetchLightPlacementData(source)
  const positions: EntertainmentLightPosition[] = []
  for (const lightId of lightIds) {
    const entertainmentServiceId = placementData.entertainmentServiceIdByLightId.get(lightId)
    if (!entertainmentServiceId) continue
    const deviceId = placementData.deviceIdByLightId.get(lightId)
    const roomDimensionsM = deviceId ? resolveRoomDimensionsM(deviceId, placementData.rooms, placementData.heyHueRooms) : undefined
    const position = deviceId ? deriveDefaultPosition(deviceId, placementData.devicePositions, roomDimensionsM) : { x: 0, y: 1, z: 0 }
    positions.push({ entertainmentServiceId, positions: [position] })
  }

  return createBridgeEntertainmentConfiguration(source, { name: 'HeyHue Huephoria', configurationType: 'music', positions })
}
