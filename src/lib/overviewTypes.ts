import type { GradientInfo, GradientPoint } from '../hooks/useLightExtras'
import type { DeviceCategory } from './deviceCategory'

export const BRIDGE_RESOURCE_TYPES = [
  'bridge',
  'bridge_home',
  'room',
  'device',
  'light',
  'grouped_light',
  'scene',
  'temperature',
  'motion',
  'light_level',
  'contact',
  'zigbee_connectivity',
] as const

export interface V2ResourceRef {
  rid: string
  rtype: string
}

export interface BridgeRoom {
  id: string
  id_v1?: string
  metadata?: { name?: string }
  children?: V2ResourceRef[]
  services?: V2ResourceRef[]
}

export interface V2Light {
  id: string
  on?: { on: boolean }
  color?: { xy: { x: number; y: number } }
  color_temperature?: {
    mirek: number
    mirek_valid?: boolean
    mirek_schema?: { mirek_minimum: number; mirek_maximum: number }
  }
  dimming?: { brightness: number }
  metadata?: { function?: string }
  powerup?: { preset?: string }
  gradient?: { points?: GradientPoint[]; mode?: string; points_capable?: number; mode_values?: string[] }
}

export interface V2GroupedLight {
  id: string
  on?: { on: boolean }
  dimming?: { brightness: number }
}

export interface V2Temperature {
  id: string
  owner?: V2ResourceRef
  temperature?: { temperature: number; temperature_valid?: boolean }
  enabled?: boolean
}

export interface V2Motion {
  id: string
  owner?: V2ResourceRef
  enabled?: boolean
}

export interface V2LightLevel {
  id: string
  owner?: V2ResourceRef
  enabled?: boolean
}

export interface V2Contact {
  id: string
  owner?: V2ResourceRef
  enabled?: boolean
}

export interface V2ZigbeeConnectivity {
  id: string
  owner?: V2ResourceRef
  status?: string
}

export interface V2Bridge {
  id: string
  bridge_id?: string
}

export interface V2BridgeHome {
  id: string
  services?: V2ResourceRef[]
}

export interface V2AnyResource {
  id: string
  type: string
}

export interface RoomDevice {
  id: string
  name: string
  category: DeviceCategory
  color: string | null
  textColor: '#000000' | '#ffffff' | null
  lightId: string | null
  on: boolean | null
  brightness: number | null
  hue: number
  sat: number
  mirek: number
  mirekValid: boolean
  ctRange?: { min: number; max: number }
  function?: string
  powerupPreset?: string
  reachable: boolean
  sensorToggleRefs: { id: string; rtype: 'motion' | 'temperature' | 'light_level' | 'contact' }[] | null
  sensorEnabled: boolean | null
  isLightStrip: boolean
  isWallWasher: boolean
  gradientInfo: GradientInfo | undefined
}

export interface RoomBackground {
  backgroundImage: string
  textColor: string
  striped?: boolean
}
