import {
  getBridgeGroups,
  getBridgeLights,
  getDevicePower,
  getDeviceSoftwareUpdates,
  getDevices,
  type BridgeLightRef,
  type BridgeSource,
  type DeviceSoftwareUpdateState,
} from './bridgeSource'
import { categorize, type DeviceCategory } from './deviceCategory'
import { displayRgbForLight, gradientAwareSwatch, rgbToCss } from './sceneColor'

export interface DeviceV1Ref {
  type: 'lights' | 'sensors'
  id: string
}

export interface DeviceUpdateEntry {
  deviceId: string
  name: string
  model?: string
  version?: string
  v1: DeviceV1Ref | null
  category: DeviceCategory
  lightColor: string | null
  light?: BridgeLightRef
  updateState?: DeviceSoftwareUpdateState
  updateId?: string
  batteryLevel?: number
  batteryState?: string
  roomName: string | null
}

export function versionClassFor(updateState: DeviceSoftwareUpdateState | undefined): string {
  if (updateState === 'installing') return 'device-version-installing'
  if (updateState === 'install_failed') return 'device-version-failed'
  if (updateState === 'update_available' || updateState === 'ready_to_install') {
    return 'device-version-pending'
  }
  return 'device-version-current'
}

function parseV1Ref(idV1: string | null | undefined): DeviceV1Ref | null {
  const match = idV1 ? /^\/(lights|sensors)\/(.+)$/.exec(idV1) : null
  return match ? { type: match[1] as 'lights' | 'sensors', id: match[2] } : null
}

export async function getDeviceUpdateList(source: BridgeSource): Promise<DeviceUpdateEntry[]> {
  const [devices, updates, power, lights, rooms] = await Promise.all([
    getDevices(source),
    getDeviceSoftwareUpdates(source),
    getDevicePower(source),
    getBridgeLights(source),
    getBridgeGroups(source, 'room'),
  ])
  const lightById = new Map(lights.map((l) => [l.id, l]))

  return devices.map((device) => {
    const update = updates.find((u) => u.owner?.rid === device.id)
    const batteryEntry = power.find((p) => p.owner?.rid === device.id)
    const category = categorize(device)
    const v1 = category === 'switches' ? null : parseV1Ref(device.id_v1)
    const lightService = category === 'lights' ? device.services?.find((s) => s.rtype === 'light') : undefined
    const light = lightService ? lightById.get(lightService.rid) : undefined
    const displayRgb = displayRgbForLight(light)
    const room = rooms.find((r) => r.children?.some((c) => c.rtype === 'device' && c.rid === device.id))
    return {
      deviceId: device.id,
      name: device.metadata?.name ?? device.id,
      model: device.product_data?.model_id,
      version: device.product_data?.software_version,
      v1,
      category,
      lightColor: gradientAwareSwatch(light?.gradient?.points, displayRgb ? rgbToCss(displayRgb) : null, light?.on?.on),
      light,
      updateState: update?.state,
      updateId: update?.id,
      batteryLevel: batteryEntry?.power_state?.battery_level,
      batteryState: batteryEntry?.power_state?.battery_state,
      roomName: room?.metadata?.name ?? null,
    }
  })
}
