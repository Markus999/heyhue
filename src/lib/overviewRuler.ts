import type { UnitSystem } from './storage'
import { IMPERIAL_RULER_TICK_METERS } from './units'
import { BASE_PX_PER_METER } from './overviewCoords'

export const RULER_TICK_METERS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 50, 100]
export const RULER_MIN_TICK_SPACING_PX = 48
export const RULER_THICKNESS_PX = 22

export function pickRulerInterval(pixelsPerMeter: number, candidatesM: number[]): number {
  for (const meters of candidatesM) {
    if (meters * pixelsPerMeter >= RULER_MIN_TICK_SPACING_PX) return meters
  }
  return candidatesM[candidatesM.length - 1]
}

export function computeRulerTicks(
  canvasLengthPx: number,
  zoom: number,
  panOffset: number,
  originRawPx: number,
  unitSystem: UnitSystem,
): { meters: number; pos: number }[] {
  const half = canvasLengthPx / 2
  const toScreen = (rawPx: number) => half + zoom * (rawPx - half) + panOffset
  const toRelativeMeters = (visualPx: number) =>
    (half + (visualPx - panOffset - half) / zoom - originRawPx) / BASE_PX_PER_METER
  const interval = pickRulerInterval(BASE_PX_PER_METER * zoom, unitSystem === 'imperial' ? IMPERIAL_RULER_TICK_METERS : RULER_TICK_METERS)
  const startIndex = Math.max(0, Math.floor(toRelativeMeters(0) / interval))
  const endIndex = Math.ceil(toRelativeMeters(canvasLengthPx) / interval)
  const ticks: { meters: number; pos: number }[] = []
  for (let i = startIndex; i <= endIndex; i++) {
    const meters = Math.round(i * interval * 100) / 100
    ticks.push({ meters, pos: toScreen(originRawPx + meters * BASE_PX_PER_METER) })
  }
  return ticks
}
