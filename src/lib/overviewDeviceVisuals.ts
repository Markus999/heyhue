import type { DeviceCategory } from './deviceCategory'
import { gradientAwareSwatch } from './sceneColor'
import type { RoomDevice } from './overviewTypes'

export const CATEGORY_GLYPHS: Record<DeviceCategory, string> = {
  bridges: '🌉',
  lights: '💡',
  plugs: '🔌',
  sensors: '🌡',
  switches: '🔘',
  other: '⬤',
}

export function deviceSwatchColor(device: RoomDevice): string | null {
  return gradientAwareSwatch(device.gradientInfo?.points, device.color, device.on ?? undefined)
}

export function deviceIconBackground(device: RoomDevice): string {
  return deviceSwatchColor(device) ?? '#000'
}

export function deviceIconShapeClass(device: RoomDevice): string {
  if (device.isLightStrip) return ' room-device-icon-strip'
  if (device.isWallWasher) return ' room-device-icon-washer'
  return ''
}
