import type { GradientPreview } from './gradientStyles'
import { lerpColor, type RgbColor } from './sceneEffects'

export interface TerrainPoint {
  x: number
  z: number
  r: number
  g: number
  b: number
  brightness: number
  gradient?: GradientPreview
}

export const FLOOR = { r: 14, g: 18, b: 32 }
export const FLOOR_CSS = `rgb(${FLOOR.r}, ${FLOOR.g}, ${FLOOR.b})`

export const GRID_EXTENT = 1.3
export const SPIN_DEG = 30
export const TILT_DEG = 35

export const TERRAIN_SPREAD = 2
export const TERRAIN_GRID_EXTENT = GRID_EXTENT * TERRAIN_SPREAD

export interface TerrainSettings {
  sigma: number
  peakBlend: number
  heightScale: number
  gridSteps: number
}

export const DEFAULT_TERRAIN_SETTINGS: TerrainSettings = {
  sigma: 0.22,
  peakBlend: 0,
  heightScale: 0.9,
  gridSteps: 38,
}

export function project(px: number, pz: number, height: number, spinRad: number, tiltRad: number): { x: number; y: number } {
  const cosSpin = Math.cos(spinRad)
  const sinSpin = Math.sin(spinRad)
  const x1 = px * cosSpin - pz * sinSpin
  const y1 = px * sinSpin + pz * cosSpin
  const cosTilt = Math.cos(tiltRad)
  const sinTilt = Math.sin(tiltRad)
  return { x: x1, y: y1 * cosTilt - height * sinTilt }
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

export function clampToGridExtent(v: number): number {
  return Math.max(-TERRAIN_GRID_EXTENT, Math.min(TERRAIN_GRID_EXTENT, v))
}

const GRADIENT_HALF_LENGTH = 0.5

function gradientColorAt({ colors, smooth }: GradientPreview, along: number): RgbColor {
  const t = Math.max(0, Math.min(1, along))
  if (!smooth) return colors[Math.min(colors.length - 1, Math.floor(t * colors.length))]
  const at = t * (colors.length - 1)
  const i = Math.min(Math.max(0, colors.length - 2), Math.floor(at))
  return lerpColor(colors[i], colors[i + 1] ?? colors[i], at - i)
}

export function drawLightTerrain(
  ctx: CanvasRenderingContext2D,
  points: TerrainPoint[],
  width: number,
  height: number,
  settings: TerrainSettings = DEFAULT_TERRAIN_SETTINGS,
  roomAspect?: RoomAspectExtents,
) {
  ctx.clearRect(0, 0, width, height)
  ctx.fillStyle = FLOOR_CSS
  ctx.fillRect(0, 0, width, height)

  const spinRad = (SPIN_DEG * Math.PI) / 180
  const tiltRad = (TILT_DEG * Math.PI) / 180
  const floor = FLOOR
  const { sigma, peakBlend, heightScale, gridSteps } = settings

  const grid: { x: number; z: number; h: number; r: number; g: number; b: number; proj: { x: number; y: number } }[][] = []
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (let gi = 0; gi <= gridSteps; gi++) {
    const gx = -TERRAIN_GRID_EXTENT + (2 * TERRAIN_GRID_EXTENT * gi) / gridSteps
    const row: (typeof grid)[number] = []
    for (let gj = 0; gj <= gridSteps; gj++) {
      const gz = -TERRAIN_GRID_EXTENT + (2 * TERRAIN_GRID_EXTENT * gj) / gridSteps
      let hMax = 0
      let hSum = 0
      let wSum = 0
      let rSum = 0
      let gSum = 0
      let bSum = 0
      for (const p of points) {
        const along = gx - p.x
        const dx = p.gradient ? Math.max(0, Math.abs(along) - GRADIENT_HALF_LENGTH) : along
        const dz = gz - p.z
        const w = Math.exp(-(dx * dx + dz * dz) / (2 * sigma * sigma))
        const color = p.gradient ? gradientColorAt(p.gradient, 0.5 + along / (2 * GRADIENT_HALF_LENGTH)) : p
        const bump = p.brightness * w
        hMax = Math.max(hMax, bump)
        hSum += bump
        wSum += w
        rSum += color.r * w
        gSum += color.g * w
        bSum += color.b * w
      }
      const h = lerp(Math.min(1.2, hMax), Math.min(1.2, hSum), peakBlend)
      const t = Math.max(0, Math.min(1, h))
      const r = wSum > 1e-6 ? lerp(floor.r, rSum / wSum, t) : floor.r
      const g = wSum > 1e-6 ? lerp(floor.g, gSum / wSum, t) : floor.g
      const b = wSum > 1e-6 ? lerp(floor.b, bSum / wSum, t) : floor.b
      const proj = project(gx, gz, h * heightScale, spinRad, tiltRad)
      minX = Math.min(minX, proj.x)
      maxX = Math.max(maxX, proj.x)
      minY = Math.min(minY, proj.y)
      maxY = Math.max(maxY, proj.y)
      row.push({ x: gx, z: gz, h, r, g, b, proj })
    }
    grid.push(row)
  }

  const margin = 4
  const scale = Math.min((width - margin * 2) / (maxX - minX || 1), (height - margin * 2) / (maxY - minY || 1))
  const offsetX = width / 2 - ((minX + maxX) / 2) * scale
  const offsetY = height / 2 - ((minY + maxY) / 2) * scale
  const toCanvas = (p: { x: number; y: number }) => ({ x: p.x * scale + offsetX, y: p.y * scale + offsetY })

  const quads: { depth: number; corners: { x: number; y: number }[]; color: string }[] = []
  for (let gi = 0; gi < gridSteps; gi++) {
    for (let gj = 0; gj < gridSteps; gj++) {
      const a = grid[gi][gj]
      const b = grid[gi + 1][gj]
      const c = grid[gi + 1][gj + 1]
      const d = grid[gi][gj + 1]
      const depth = a.x * Math.sin(spinRad) + a.z * Math.cos(spinRad)
      const r = Math.round((a.r + b.r + c.r + d.r) / 4)
      const g = Math.round((a.g + b.g + c.g + d.g) / 4)
      const bl = Math.round((a.b + b.b + c.b + d.b) / 4)
      quads.push({
        depth,
        corners: [toCanvas(a.proj), toCanvas(b.proj), toCanvas(c.proj), toCanvas(d.proj)],
        color: `rgb(${r}, ${g}, ${bl})`,
      })
    }
  }
  quads.sort((p, q) => p.depth - q.depth)

  for (const quad of quads) {
    ctx.beginPath()
    ctx.moveTo(quad.corners[0].x, quad.corners[0].y)
    for (let i = 1; i < quad.corners.length; i++) ctx.lineTo(quad.corners[i].x, quad.corners[i].y)
    ctx.closePath()
    ctx.fillStyle = quad.color
    ctx.fill()
  }

  drawRoomBoundary(ctx, spinRad, tiltRad, toCanvas, roomAspect)
}

export interface RoomAspectExtents {
  xExtent: number
  zExtent: number
}

export function drawRoomBoundary(
  ctx: CanvasRenderingContext2D,
  spinRad: number,
  tiltRad: number,
  toCanvas: (p: { x: number; y: number }) => { x: number; y: number },
  roomAspect: RoomAspectExtents = { xExtent: 1, zExtent: 1 },
) {
  const { xExtent, zExtent } = roomAspect
  const corners = [
    toCanvas(project(-xExtent, -zExtent, 0, spinRad, tiltRad)),
    toCanvas(project(xExtent, -zExtent, 0, spinRad, tiltRad)),
    toCanvas(project(xExtent, zExtent, 0, spinRad, tiltRad)),
    toCanvas(project(-xExtent, zExtent, 0, spinRad, tiltRad)),
  ]
  ctx.beginPath()
  ctx.moveTo(corners[0].x, corners[0].y)
  for (let i = 1; i < corners.length; i++) ctx.lineTo(corners[i].x, corners[i].y)
  ctx.closePath()
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)'
  ctx.lineWidth = 1
  ctx.stroke()
}

export function drawPlacementSwatches(ctx: CanvasRenderingContext2D, points: TerrainPoint[], width: number, height: number) {
  ctx.clearRect(0, 0, width, height)
  ctx.fillStyle = FLOOR_CSS
  ctx.fillRect(0, 0, width, height)

  for (const p of points) {
    const cx = ((p.x + 1) / 2) * width
    const cy = ((p.z + 1) / 2) * height
    ctx.beginPath()
    ctx.arc(cx, cy, 5 + p.brightness * 6, 0, Math.PI * 2)
    ctx.fillStyle = `rgb(${p.r}, ${p.g}, ${p.b})`
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)'
    ctx.lineWidth = 1
    ctx.stroke()
  }
}
