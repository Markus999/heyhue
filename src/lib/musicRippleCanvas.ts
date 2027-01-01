import { FLOOR, FLOOR_CSS, SPIN_DEG, TILT_DEG, drawRoomBoundary, lerp, project, type RoomAspectExtents } from './musicTerrainCanvas'

export interface RipplePoint {
  value: number
  r: number
  g: number
  b: number
}

export const RIPPLE_GRID_STEPS = 20

export function drawWaveRipple(
  ctx: CanvasRenderingContext2D,
  points: RipplePoint[],
  realPoints: { x: number; z: number }[],
  width: number,
  height: number,
  flat = false,
  roomAspect?: RoomAspectExtents,
): { x: number; y: number }[] {
  ctx.clearRect(0, 0, width, height)
  ctx.fillStyle = FLOOR_CSS
  ctx.fillRect(0, 0, width, height)

  const cols = Math.round(Math.sqrt(points.length))
  if (cols < 1 || points.length !== cols * cols) return []

  const spinRad = (SPIN_DEG * Math.PI) / 180
  const tiltRad = (TILT_DEG * Math.PI) / 180

  let toCanvas: (gx: number, gz: number) => { x: number; y: number }
  let clipToRoom = () => {}
  let drawBoundary = () => {}
  if (flat) {
    toCanvas = (gx, gz) => ({ x: ((gx + 1) / 2) * width, y: ((gz + 1) / 2) * height })
  } else {
    const { xExtent, zExtent } = roomAspect ?? { xExtent: 1, zExtent: 1 }
    const corners = [
      project(-xExtent, -zExtent, 0, spinRad, tiltRad),
      project(xExtent, -zExtent, 0, spinRad, tiltRad),
      project(xExtent, zExtent, 0, spinRad, tiltRad),
      project(-xExtent, zExtent, 0, spinRad, tiltRad),
    ]
    const minX = Math.min(...corners.map((c) => c.x))
    const maxX = Math.max(...corners.map((c) => c.x))
    const minY = Math.min(...corners.map((c) => c.y))
    const maxY = Math.max(...corners.map((c) => c.y))
    const margin = 8
    const scale = Math.min((width - margin * 2) / (maxX - minX || 1), (height - margin * 2) / (maxY - minY || 1))
    const offsetX = width / 2 - ((minX + maxX) / 2) * scale
    const offsetY = height / 2 - ((minY + maxY) / 2) * scale
    const projectToCanvas = (p: { x: number; y: number }) => ({ x: p.x * scale + offsetX, y: p.y * scale + offsetY })
    toCanvas = (gx, gz) => projectToCanvas(project(gx, gz, 0, spinRad, tiltRad))
    clipToRoom = () => {
      ctx.beginPath()
      for (const corner of corners.map(projectToCanvas)) ctx.lineTo(corner.x, corner.y)
      ctx.clip()
    }
    drawBoundary = () => drawRoomBoundary(ctx, spinRad, tiltRad, projectToCanvas, roomAspect)
  }

  const cornerAt = (gi: number, gj: number) => toCanvas(-1 + (2 * gi) / cols, -1 + (2 * gj) / cols)
  const colorAt = (p: RipplePoint) => ({
    r: lerp(FLOOR.r, p.r, p.value),
    g: lerp(FLOOR.g, p.g, p.value),
    b: lerp(FLOOR.b, p.b, p.value),
  })

  ctx.save()
  clipToRoom()
  for (let gi = 0; gi < cols; gi++) {
    for (let gj = 0; gj < cols; gj++) {
      const { r, g, b } = colorAt(points[gi * cols + gj])
      const fill = `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`
      ctx.beginPath()
      for (const corner of [cornerAt(gi, gj), cornerAt(gi + 1, gj), cornerAt(gi + 1, gj + 1), cornerAt(gi, gj + 1)]) ctx.lineTo(corner.x, corner.y)
      ctx.closePath()
      ctx.fillStyle = fill
      ctx.fill()
      ctx.strokeStyle = fill
      ctx.lineWidth = 1
      ctx.stroke()
    }
  }
  ctx.restore()

  drawBoundary()

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)'
  ctx.lineWidth = 1.5
  const markerPositions: { x: number; y: number }[] = []
  for (const rp of realPoints) {
    const p = toCanvas(rp.x, rp.z)
    markerPositions.push(p)
    ctx.beginPath()
    ctx.arc(p.x, p.y, 4, 0, Math.PI * 2)
    ctx.stroke()
  }
  return markerPositions
}
