import {
  createBridgeEntertainmentConfiguration,
  type BridgeEntertainmentConfiguration,
  type BridgeSource,
  type EntertainmentLightPosition,
} from './bridgeSource'
import { deriveDefaultPosition, fetchLightPlacementData, resolvePositions, resolveRoomDimensionsM } from './entertainmentPlacement'
import { saveRestGradientLightIds } from './storage'

export type HuephoriaAreaType = 'music' | 'other'

const SCENE_AREA_NAME_PREFIX = 'HeyHue: '

export function isHuephoriaArea(config: BridgeEntertainmentConfiguration): boolean {
  if (config.configuration_type === 'music') return true
  return config.configuration_type === 'other' && !(config.metadata?.name ?? '').startsWith(SCENE_AREA_NAME_PREFIX)
}

export function hasLights(config: BridgeEntertainmentConfiguration): boolean {
  return (config.light_services ?? []).length > 0
}

export function pickHuephoriaArea(
  areas: BridgeEntertainmentConfiguration[],
  preferredId: string | null,
): BridgeEntertainmentConfiguration | undefined {
  return (
    areas.find((c) => c.id === preferredId) ??
    areas.find((c) => c.status === 'active') ??
    areas.find((c) => c.configuration_type === 'music') ??
    areas[0]
  )
}

export interface NewHuephoriaArea {
  type: HuephoriaAreaType
  lightIds: string[]
  splitLightIds: string[]
  restGradientLightIds: string[]
}

export async function createHuephoriaArea(
  source: BridgeSource,
  { type, lightIds, splitLightIds, restGradientLightIds }: NewHuephoriaArea,
): Promise<string> {
  const placementData = await fetchLightPlacementData(source)
  const positions: EntertainmentLightPosition[] = []
  for (const lightId of lightIds) {
    const entertainmentServiceId = placementData.entertainmentServiceIdByLightId.get(lightId)
    if (!entertainmentServiceId) continue
    const deviceId = placementData.deviceIdByLightId.get(lightId)
    const roomDimensionsM = deviceId ? resolveRoomDimensionsM(deviceId, placementData.rooms, placementData.heyHueRooms) : undefined
    const position = deviceId ? deriveDefaultPosition(deviceId, placementData.devicePositions, roomDimensionsM) : { x: 0, y: 1, z: 0 }
    positions.push({ entertainmentServiceId, positions: resolvePositions(position, splitLightIds.includes(lightId)) })
  }

  const configId = await createBridgeEntertainmentConfiguration(source, {
    name: type === 'music' ? 'HeyHue Huephoria' : 'HeyHue Huephoria (no audio)',
    configurationType: type,
    positions,
  })
  if (restGradientLightIds.length > 0) saveRestGradientLightIds(configId, restGradientLightIds)
  return configId
}

export function streamingConflict(
  config: BridgeEntertainmentConfiguration,
  configs: BridgeEntertainmentConfiguration[],
): string | undefined {
  if (config.status === 'active') return undefined
  const lightIds = new Set((config.light_services ?? []).map((s) => s.rid))
  const other = configs.find(
    (c) => c.id !== config.id && c.status === 'active' && (c.light_services ?? []).some((s) => lightIds.has(s.rid)),
  )
  return other && `"${other.metadata?.name ?? other.id}" is already streaming to some of these lights. Stop it first.`
}
