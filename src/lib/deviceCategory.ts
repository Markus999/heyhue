import type { Device } from '../api/hueBridge'

export const DEVICE_CATEGORIES = ['bridges', 'lights', 'plugs', 'sensors', 'switches', 'other'] as const
export type DeviceCategory = (typeof DEVICE_CATEGORIES)[number]

export const DEVICE_CATEGORY_LABELS: Record<DeviceCategory, string> = {
  bridges: 'Bridge',
  lights: 'Lights',
  plugs: 'Smart plugs',
  sensors: 'Sensors',
  switches: 'Switches',
  other: 'Other',
}

export function categorize(device: Device): DeviceCategory {
  const rtypes = new Set((device.services ?? []).map((s) => s.rtype))
  if (rtypes.has('bridge')) return 'bridges'
  if (rtypes.has('button')) return 'switches'
  if (rtypes.has('light')) return device.metadata?.archetype === 'plug' ? 'plugs' : 'lights'
  if (rtypes.has('motion') || rtypes.has('temperature') || rtypes.has('light_level')) return 'sensors'
  if (rtypes.has('contact') || rtypes.has('tamper') || rtypes.has('camera_motion')) return 'sensors'

  if (!device.id_v1) {
    const name = `${device.product_data?.product_name ?? ''} ${device.product_data?.model_id ?? ''}`.toLowerCase()
    if (name.includes('bridge')) return 'bridges'
  }
  return 'other'
}
