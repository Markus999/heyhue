import { DEFAULT_CT_MAX, DEFAULT_CT_MIN } from './colorWheel'

export interface SceneLightState {
  on?: boolean
  bri?: number
  xy?: [number, number]
  ct?: number
  hue?: number
  sat?: number
}

function clamp8(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)))
}

function toSrgb(linear: number): number {
  return linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055
}

function toLinear(srgb: number): number {
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4
}

export function xyToRgb(x: number, y: number): [number, number, number] {
  if (y === 0) return [0, 0, 0]
  const Y = 1
  const X = (Y / y) * x
  const Z = (Y / y) * (1 - x - y)

  const rLinear = X * 1.656492 - Y * 0.354851 - Z * 0.255038
  const gLinear = -X * 0.707196 + Y * 1.655397 + Z * 0.036152
  const bLinear = X * 0.051713 - Y * 0.121364 + Z * 1.01153

  const r = toSrgb(Math.max(0, rLinear))
  const g = toSrgb(Math.max(0, gLinear))
  const b = toSrgb(Math.max(0, bLinear))

  const max = Math.max(r, g, b, 1)
  return [clamp8((r / max) * 255), clamp8((g / max) * 255), clamp8((b / max) * 255)]
}

export function rgbToXy(r: number, g: number, b: number): [number, number] {
  const rLinear = toLinear(r / 255)
  const gLinear = toLinear(g / 255)
  const bLinear = toLinear(b / 255)

  const X = rLinear * 0.664511 + gLinear * 0.154324 + bLinear * 0.162028
  const Y = rLinear * 0.283881 + gLinear * 0.668433 + bLinear * 0.047685
  const Z = rLinear * 0.000088 + gLinear * 0.07231 + bLinear * 0.986039

  const sum = X + Y + Z
  if (sum === 0) return [0, 0]
  return [X / sum, Y / sum]
}

export function mirekToRgb(mirek: number): [number, number, number] {
  const kelvin = 1_000_000 / mirek
  const temp = kelvin / 100

  const r = temp <= 66 ? 255 : 329.698727446 * (temp - 60) ** -0.1332047592
  const g =
    temp <= 66
      ? 99.4708025861 * Math.log(temp) - 161.1195681661
      : 288.1221695283 * (temp - 60) ** -0.0755148492
  const b = temp >= 66 ? 255 : temp <= 19 ? 0 : 138.5177312231 * Math.log(temp - 10) - 305.0447927307

  return [clamp8(r), clamp8(g), clamp8(b)]
}

export function rgbToApproximateMirek(r: number, g: number, b: number, min = DEFAULT_CT_MIN, max = DEFAULT_CT_MAX): number {
  let best = min
  let bestDistance = Infinity
  for (let mirek = min; mirek <= max; mirek++) {
    const [cr, cg, cb] = mirekToRgb(mirek)
    const distance = (cr - r) ** 2 + (cg - g) ** 2 + (cb - b) ** 2
    if (distance < bestDistance) {
      bestDistance = distance
      best = mirek
    }
  }
  return best
}

export function hueSatToRgb(hue: number, sat: number): [number, number, number] {
  const h = (hue / 65535) * 360
  const s = sat / 254
  const c = s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = 1 - c
  const [r1, g1, b1] =
    h < 60
      ? [c, x, 0]
      : h < 120
        ? [x, c, 0]
        : h < 180
          ? [0, c, x]
          : h < 240
            ? [0, x, c]
            : h < 300
              ? [x, 0, c]
              : [c, 0, x]
  return [clamp8((r1 + m) * 255), clamp8((g1 + m) * 255), clamp8((b1 + m) * 255)]
}

export function rgbToHueSat(r: number, g: number, b: number): { hue: number; sat: number } {
  const rN = r / 255
  const gN = g / 255
  const bN = b / 255
  const max = Math.max(rN, gN, bN)
  const min = Math.min(rN, gN, bN)
  const delta = max - min

  let h = 0
  if (delta !== 0) {
    if (max === rN) h = 60 * (((gN - bN) / delta) % 6)
    else if (max === gN) h = 60 * ((bN - rN) / delta + 2)
    else h = 60 * ((rN - gN) / delta + 4)
  }
  if (h < 0) h += 360

  const s = max === 0 ? 0 : delta / max
  return { hue: Math.round((h / 360) * 65535), sat: Math.round(s * 254) }
}

export function rgbToCss([r, g, b]: [number, number, number]): string {
  return `rgb(${r}, ${g}, ${b})`
}

export function rgbaToCss([r, g, b]: [number, number, number], alpha: number): string {
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

export function compositeOver(
  fg: [number, number, number],
  bg: [number, number, number],
  alpha: number,
): [number, number, number] {
  return [
    Math.round(fg[0] * alpha + bg[0] * (1 - alpha)),
    Math.round(fg[1] * alpha + bg[1] * (1 - alpha)),
    Math.round(fg[2] * alpha + bg[2] * (1 - alpha)),
  ]
}

export function readableTextColor([r, g, b]: [number, number, number]): '#000000' | '#ffffff' {
  const yiq = (r * 299 + g * 587 + b * 114) / 1000
  return yiq >= 128 ? '#000000' : '#ffffff'
}

export function averageRgb(colors: [number, number, number][]): [number, number, number] {
  const sum = colors.reduce(([r, g, b], [nr, ng, nb]) => [r + nr, g + ng, b + nb], [0, 0, 0])
  return [Math.round(sum[0] / colors.length), Math.round(sum[1] / colors.length), Math.round(sum[2] / colors.length)]
}

export interface DisplayLightState {
  on?: { on?: boolean }
  color?: { xy: { x: number; y: number } }
  color_temperature?: { mirek?: number }
}

export function displayRgbForLight(light: DisplayLightState | undefined): [number, number, number] | null {
  if (light === undefined) return null
  const colorRgb: [number, number, number] | null = light.color
    ? xyToRgb(light.color.xy.x, light.color.xy.y)
    : typeof light.color_temperature?.mirek === 'number'
      ? mirekToRgb(light.color_temperature.mirek)
      : null
  const isOn = light.on?.on
  return isOn === false ? [0, 0, 0] : (colorRgb ?? (isOn === true ? [255, 255, 255] : null))
}

export function gradientAwareSwatch(
  gradientPoints: { color: { xy: { x: number; y: number } } }[] | undefined,
  flatColor: string | null,
  isOn: boolean | undefined,
): string | null {
  if (isOn !== false && gradientPoints && gradientPoints.length > 1) {
    return `linear-gradient(to right, ${gradientPoints.map((p) => rgbToCss(xyToRgb(p.color.xy.x, p.color.xy.y))).join(', ')})`
  }
  return flatColor
}

export interface LightEditColorState {
  hue: number
  sat: number
  mirek: number
  mirekValid: boolean
  ctRange?: { min: number; max: number }
}

export function lightEditColorState(
  light:
    | {
        color?: { xy: { x: number; y: number } }
        color_temperature?: {
          mirek?: number
          mirek_valid?: boolean
          mirek_schema?: { mirek_minimum: number; mirek_maximum: number }
        }
      }
    | undefined,
): LightEditColorState {
  const hueSat = light?.color ? rgbToHueSat(...xyToRgb(light.color.xy.x, light.color.xy.y)) : null
  const ctSchema = light?.color_temperature?.mirek_schema
  return {
    hue: hueSat?.hue ?? 0,
    sat: hueSat?.sat ?? 254,
    mirek: light?.color_temperature?.mirek ?? 366,
    mirekValid: light?.color_temperature?.mirek_valid ?? false,
    ctRange: ctSchema ? { min: ctSchema.mirek_minimum, max: ctSchema.mirek_maximum } : undefined,
  }
}

export function stateHasColor(state: SceneLightState): boolean {
  return state.xy !== undefined || state.ct !== undefined || state.hue !== undefined
}

export function colorForStateRgb(state: SceneLightState): [number, number, number] | null {
  if (state.xy) return xyToRgb(state.xy[0], state.xy[1])
  if (state.ct !== undefined) return mirekToRgb(state.ct)
  if (state.hue !== undefined) return hueSatToRgb(state.hue, state.sat ?? 254)
  return null
}

export function colorForState(state: SceneLightState): string | null {
  const rgb = colorForStateRgb(state)
  return rgb ? rgbToCss(rgb) : null
}

export function swatchColorForScene(
  lightStates: Record<string, SceneLightState>,
): string | null {
  const states = Object.values(lightStates)
  const state = states.find((s) => s.on !== false && stateHasColor(s)) ?? states.find(stateHasColor)
  return state ? colorForState(state) : null
}

export interface V2SceneAction {
  target: { rid: string }
  action?: {
    on?: { on: boolean }
    color?: { xy: { x: number; y: number } }
    color_temperature?: { mirek: number }
  }
}

export function sceneLightStatesFromV2Actions(actions: V2SceneAction[]): Record<string, SceneLightState> {
  const states: Record<string, SceneLightState> = {}
  for (const { target, action } of actions) {
    if (!action) continue
    states[target.rid] = {
      on: action.on?.on,
      xy: action.color ? [action.color.xy.x, action.color.xy.y] : undefined,
      ct: action.color_temperature?.mirek,
    }
  }
  return states
}
