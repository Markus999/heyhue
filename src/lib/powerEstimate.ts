export interface V1Light {
  name?: string
  type?: string
  modelid?: string
  state?: { on?: boolean; bri?: number; reachable?: boolean }
  [key: string]: unknown
}

const WATTAGE_BY_MODEL: Record<string, number> = {
  LCT001: 8.5,
  LCT007: 8.5,
  LCT010: 9.5,
  LCT011: 9.5,
  LCT014: 9.5,
  LCT015: 9.5,
  LCT016: 9.5,
  LCA001: 8,
  LCA002: 8,
  LCA003: 8,
  LCA005: 8,
  LCA006: 8,
  LCA007: 8,
  LCT012: 5.5,

  LTW001: 9.5,
  LTW004: 9.5,
  LTW010: 9.5,
  LTW015: 9.5,
  LTW011: 9.5,
  LTA001: 8,
  LTA002: 8,
  LTA003: 8,
  LTW012: 5.5,
  LTW013: 5.5,

  LWB004: 9.5,
  LWB006: 9.5,
  LWB007: 9.5,
  LWB010: 9.5,
  LWB014: 9.5,
  LWA001: 8,
  LWA003: 8,
  LWA004: 8,
  LWA007: 8,
  LWA008: 8,
  LWA009: 8,

  LCG002: 5.5,
  LTG002: 5.5,
  LWG001: 5.5,
  LWG004: 5.5,

  LST001: 15,
  LST002: 20.5,
  LCL001: 20.5,
  LCL002: 22.5,
  LLC010: 6.5,
  LLC011: 6.5,
  LLC012: 6.5,
  LLC013: 6.5,
  LLC020: 6.5,
}

const DEFAULT_BULB_WATTS = 9

function isBulbType(type: string | undefined): boolean {
  return typeof type === 'string' && /light$/i.test(type) && type !== 'On/Off plug-in unit'
}

export function ratedWattage(light: V1Light): number | null {
  if (light.modelid !== undefined && WATTAGE_BY_MODEL[light.modelid] !== undefined) {
    return WATTAGE_BY_MODEL[light.modelid]
  }
  return isBulbType(light.type) ? DEFAULT_BULB_WATTS : null
}

export interface PowerEstimate {
  watts: number
  ratedWatts: number | null
  on: boolean
}

export function estimatePower(light: V1Light): PowerEstimate {
  const on = Boolean(light.state?.on)
  const ratedWatts = ratedWattage(light)
  if (!on || ratedWatts === null) {
    return { watts: 0, ratedWatts, on }
  }

  const bri = light.state?.bri
  const dimScale = typeof bri === 'number' ? Math.max(bri, 1) / 254 : 1
  return { watts: ratedWatts * dimScale, ratedWatts, on }
}

export function estimateTotalKWh(lights: Record<string, V1Light>): number {
  return Object.values(lights).reduce((sum, light) => sum + estimatePower(light).watts, 0) / 1000
}

export function manualEntriesKWh(entries: { watts: number }[]): number {
  return entries.reduce((sum, e) => sum + e.watts, 0) / 1000
}

const BRIDGE_WATTAGE_BY_MODEL: Record<string, number> = {
  BSB001: 3,
  BSB002: 3,
  BSB003: 5,
}

const DEFAULT_BRIDGE_WATTS = BRIDGE_WATTAGE_BY_MODEL.BSB002

export function bridgeWattage(modelId: string | undefined): number {
  return (modelId ? BRIDGE_WATTAGE_BY_MODEL[modelId] : undefined) ?? DEFAULT_BRIDGE_WATTS
}
