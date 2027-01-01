export const BASE_PX_PER_METER = 40

export const FIT_FRACTION = 0.85

export const DEFAULT_WALL_HEIGHT_M = 2

export const MIN_ZOOM = 0.2
export const MAX_ZOOM = 3
export const ZOOM_STEP = 0.15

export const DEFAULT_ISO_TILT_DEG = 35
export const ISO_TILT_MIN_DEG = 1
export const ISO_TILT_MAX_DEG = 75
export const DEFAULT_ISO_SPIN_DEG = 30

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))
}

export const DRAG_START_THRESHOLD_PX = 4

export const SNAP_THRESHOLD_PX = 10

export function toRawPoint(
  clientX: number,
  clientY: number,
  canvasRect: DOMRect,
  zoom: number,
  pan: { x: number; y: number },
): { x: number; y: number } {
  const halfWidth = canvasRect.width / 2
  const halfHeight = canvasRect.height / 2
  const visualX = clientX - canvasRect.left
  const visualY = clientY - canvasRect.top
  return {
    x: halfWidth + (visualX - pan.x - halfWidth) / zoom,
    y: halfHeight + (visualY - pan.y - halfHeight) / zoom,
  }
}

export function projectIsometric(x: number, y: number, z: number, spinRad: number, tiltRad: number): { x: number; y: number } {
  const cosSpin = Math.cos(spinRad)
  const sinSpin = Math.sin(spinRad)
  const x1 = x * cosSpin - y * sinSpin
  const y1 = x * sinSpin + y * cosSpin
  const cosTilt = Math.cos(tiltRad)
  const sinTilt = Math.sin(tiltRad)
  return { x: x1, y: y1 * cosTilt - z * sinTilt }
}

export function unprojectIsometricFloor(x: number, y: number, spinRad: number, tiltRad: number): { x: number; y: number } {
  const cosSpin = Math.cos(spinRad)
  const sinSpin = Math.sin(spinRad)
  const cosTilt = Math.cos(tiltRad)
  return {
    x: x * cosSpin + (y * sinSpin) / cosTilt,
    y: -x * sinSpin + (y * cosSpin) / cosTilt,
  }
}

export function toRawFloorPoint(
  clientX: number,
  clientY: number,
  canvasRect: DOMRect,
  zoom: number,
  pan: { x: number; y: number },
  view3D: boolean,
  spinRad: number,
  tiltRad: number,
): { x: number; y: number } {
  const raw = toRawPoint(clientX, clientY, canvasRect, zoom, pan)
  if (!view3D) return raw
  const centerX = canvasRect.width / 2
  const centerY = canvasRect.height / 2
  const floor = unprojectIsometricFloor(raw.x - centerX, raw.y - centerY, spinRad, tiltRad)
  return { x: centerX + floor.x, y: centerY + floor.y }
}

export function fractionToRawPixel(fraction: number, liveLengthPx: number, positionBasisPx: number): number {
  return liveLengthPx / 2 + (fraction - 0.5) * positionBasisPx
}

export function rawPixelToFraction(rawPx: number, liveLengthPx: number, positionBasisPx: number): number {
  return 0.5 + (rawPx - liveLengthPx / 2) / positionBasisPx
}

export function defaultRoomPosition(index: number): { x: number; y: number } {
  if (index === 0) return { x: 0.5, y: 0.5 }
  const step = ((index - 1) % 6) + 1
  return { x: 0.5 + step * 0.05, y: 0.5 + step * 0.05 }
}

export function computeSnapDelta(low: number, high: number, others: { low: number; high: number }[], threshold: number): number {
  let bestDelta = 0
  let bestAbs = threshold
  for (const other of others) {
    for (const edge of [low, high]) {
      for (const target of [other.low, other.high]) {
        const delta = target - edge
        if (Math.abs(delta) < bestAbs) {
          bestAbs = Math.abs(delta)
          bestDelta = delta
        }
      }
    }
  }
  return bestDelta
}
