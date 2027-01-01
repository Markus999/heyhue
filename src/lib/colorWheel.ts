import { mirekToRgb, rgbToCss } from './sceneColor'

export const WHEEL_SIZE = 200
export const WHEEL_RADIUS = WHEEL_SIZE / 2
export const DEFAULT_CT_MIN = 153
export const DEFAULT_CT_MAX = 500

export function toWheelPoint(hue: number, sat: number): { x: number; y: number } {
  const angleRad = (hue / 65535) * 2 * Math.PI
  const distance = (sat / 254) * WHEEL_RADIUS
  return { x: WHEEL_RADIUS + distance * Math.cos(angleRad), y: WHEEL_RADIUS + distance * Math.sin(angleRad) }
}

export function fromWheelPoint(dx: number, dy: number): { hue: number; sat: number } {
  const distance = Math.min(Math.hypot(dx, dy), WHEEL_RADIUS)
  let angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI
  if (angleDeg < 0) angleDeg += 360
  return {
    hue: Math.round((angleDeg / 360) * 65535),
    sat: Math.round((distance / WHEEL_RADIUS) * 254),
  }
}

export function ctGradientCss(min: number, max: number): string {
  const steps = 6
  const stops = Array.from({ length: steps }, (_, i) => {
    const t = i / (steps - 1)
    const mirek = max - t * (max - min)
    return rgbToCss(mirekToRgb(mirek))
  })
  return `linear-gradient(to right, ${stops.join(', ')})`
}
