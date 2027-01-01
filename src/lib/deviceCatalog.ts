export type CatalogEntity = 'light' | 'sensor'

export interface DeviceTypeOption {
  id: string
  label: string
  entity?: CatalogEntity
  unsupportedReason?: string
}

export interface DeviceCategory {
  id: string
  label: string
  options: DeviceTypeOption[]
}

const WIFI_CLOUD_REASON =
  "Wi-Fi + Hue cloud-account device -- a completely different commissioning path than anything HeyHue talks to (the local Zigbee bridge API). Not implemented."

export const DEVICE_CATEGORIES: DeviceCategory[] = [
  {
    id: 'lighting',
    label: 'Lighting & Smart Plugs',
    options: [{ id: 'light', label: 'Light or Smart Plug', entity: 'light' }],
  },
  {
    id: 'cameras',
    label: 'Cameras',
    options: [
      { id: 'secure-camera', label: 'Hue Secure Camera', unsupportedReason: WIFI_CLOUD_REASON },
      {
        id: 'secure-floodlight',
        label: 'Hue Secure Floodlight Camera',
        unsupportedReason: WIFI_CLOUD_REASON,
      },
    ],
  },
  {
    id: 'doorbells',
    label: 'Doorbells',
    options: [
      { id: 'secure-doorbell', label: 'Hue Secure Doorbell', unsupportedReason: WIFI_CLOUD_REASON },
    ],
  },
  {
    id: 'sensors',
    label: 'Sensors',
    options: [
      { id: 'motion-sensor', label: 'Motion Sensor', entity: 'sensor' },
      { id: 'outdoor-sensor', label: 'Hue Outdoor Sensor', entity: 'sensor' },
      { id: 'contact-sensor', label: 'Hue Contact Sensor', entity: 'sensor' },
    ],
  },
  {
    id: 'switches',
    label: 'Switches',
    options: [
      { id: 'dimmer-switch', label: 'Hue Dimmer Switch', entity: 'sensor' },
      { id: 'smart-button', label: 'Hue Smart Button', entity: 'sensor' },
      { id: 'tap-dial-switch', label: 'Hue Tap Dial Switch', entity: 'sensor' },
      {
        id: 'tap-switch',
        label: 'Hue Tap Switch',
        unsupportedReason:
          'The original Tap Switch is a battery-free Zigbee Green Power device -- it commissions by proximity to the bridge, not via the plain sensors search this project uses for everything else. Not implemented.',
      },
      {
        id: 'wall-switch',
        label: 'Hue Wall Switch Module',
        unsupportedReason:
          "Whether this registers as a v1 `sensors` or `lights` entry hasn't been confirmed against a real one -- not guessing at the join mechanism here. Not implemented.",
      },
    ],
  },
  {
    id: 'other',
    label: 'Other',
    options: [
      { id: 'sync-box', label: 'Play HDMI Sync Box', unsupportedReason: WIFI_CLOUD_REASON },
      { id: 'chime', label: 'Chime', unsupportedReason: WIFI_CLOUD_REASON },
    ],
  },
]
