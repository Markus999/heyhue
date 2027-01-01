import type { Room } from '../api/hueRooms'
import { BASE_PX_PER_METER, defaultRoomPosition, fractionToRawPixel } from './overviewCoords'

export interface RoomGeometry {
  storedPos: { x: number; y: number }
  roomPos: { x: number; y: number }
  isBeingDragged: boolean
  isShapeEditing: boolean
  liveVertices: { x: number; y: number }[]
  box: { minX: number; maxX: number; minY: number; maxY: number }
  renderLengthM: number
  renderWidthM: number
  liveCenterShiftX: number
  liveCenterShiftY: number
  frameStyle: { left: string; top: string; width: number; height: number }
}

export function computeRoomGeometry(
  room: Room,
  roomIndex: number,
  roomDragPos: { roomId: string; x: number; y: number } | null,
  shapeEditRoomId: string | null,
  shapeEditVertices: { x: number; y: number }[] | null,
  positionBasis: { width: number; height: number },
): RoomGeometry {
  const defaultPos = defaultRoomPosition(roomIndex)
  const storedPos = room.x !== null && room.y !== null ? { x: room.x, y: room.y } : defaultPos
  const isBeingDragged = roomDragPos?.roomId === room.id
  const roomPos = isBeingDragged && roomDragPos ? { x: roomDragPos.x, y: roomDragPos.y } : storedPos
  const isShapeEditing = shapeEditRoomId === room.id
  const liveVertices = isShapeEditing && shapeEditVertices ? shapeEditVertices : roomVertices(room)
  const liveBox = isShapeEditing && shapeEditVertices ? vertexBoundingBox(shapeEditVertices) : null
  const box = liveBox ?? vertexBoundingBox(liveVertices)
  const renderLengthM = box.maxX - box.minX
  const renderWidthM = box.maxY - box.minY
  const liveCenterShiftX = liveBox ? (liveBox.minX + liveBox.maxX) / 2 : 0
  const liveCenterShiftY = liveBox ? (liveBox.minY + liveBox.maxY) / 2 : 0
  return {
    storedPos,
    roomPos,
    isBeingDragged,
    isShapeEditing,
    liveVertices,
    box,
    renderLengthM,
    renderWidthM,
    liveCenterShiftX,
    liveCenterShiftY,
    frameStyle: {
      left: `calc(50% + ${(roomPos.x - 0.5) * positionBasis.width + liveCenterShiftX * BASE_PX_PER_METER}px)`,
      top: `calc(50% + ${(roomPos.y - 0.5) * positionBasis.height + liveCenterShiftY * BASE_PX_PER_METER}px)`,
      width: renderLengthM * BASE_PX_PER_METER,
      height: renderWidthM * BASE_PX_PER_METER,
    },
  }
}

export function roomVertices(room: Room): { x: number; y: number }[] {
  if (room.vertices) return room.vertices
  const halfWidth = room.lengthM / 2
  const halfHeight = room.widthM / 2
  return [
    { x: -halfWidth, y: -halfHeight },
    { x: halfWidth, y: -halfHeight },
    { x: halfWidth, y: halfHeight },
    { x: -halfWidth, y: halfHeight },
  ]
}

export function roomAreaM2(room: Room): number {
  const vertices = roomVertices(room)
  let area = 0
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i]
    const b = vertices[(i + 1) % vertices.length]
    area += a.x * b.y - b.x * a.y
  }
  return Math.abs(area) / 2
}

export function vertexBoundingBox(vertices: { x: number; y: number }[]): { minX: number; maxX: number; minY: number; maxY: number } {
  const xs = vertices.map((v) => v.x)
  const ys = vertices.map((v) => v.y)
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }
}

export function fixtureBubbleBox(
  devicePositions: { x: number; y: number }[],
  roomLengthPx: number,
  roomWidthPx: number,
  paddingPx: number,
): { left: number; top: number; width: number; height: number } | null {
  if (devicePositions.length < 1) return null
  const xs = devicePositions.map((p) => p.x)
  const ys = devicePositions.map((p) => p.y)
  const padX = roomLengthPx > 0 ? paddingPx / roomLengthPx : 0
  const padY = roomWidthPx > 0 ? paddingPx / roomWidthPx : 0
  const minX = Math.min(...xs) - padX
  const maxX = Math.max(...xs) + padX
  const minY = Math.min(...ys) - padY
  const maxY = Math.max(...ys) + padY
  return { left: minX * 100, top: minY * 100, width: (maxX - minX) * 100, height: (maxY - minY) * 100 }
}

export function clipPathForVertices(
  vertices: { x: number; y: number }[],
  box: { minX: number; maxX: number; minY: number; maxY: number },
): string {
  const width = box.maxX - box.minX || 1
  const height = box.maxY - box.minY || 1
  const points = vertices.map((v) => `${((v.x - box.minX) / width) * 100}% ${((v.y - box.minY) / height) * 100}%`).join(', ')
  return `polygon(${points})`
}

export function roomClipPath(room: Room): string | undefined {
  if (!room.vertices) return undefined
  return clipPathForVertices(room.vertices, vertexBoundingBox(roomVertices(room)))
}

export const OVERLAP_TOLERANCE_RAW_PX = 0.01 * BASE_PX_PER_METER

export function segmentsIntersect(
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  p3: { x: number; y: number },
  p4: { x: number; y: number },
  tolerancePx = 0,
): boolean {
  const orientation = (a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }) => {
    const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
    if (tolerancePx === 0) return Math.sign(cross)
    const edgeLen = Math.hypot(b.x - a.x, b.y - a.y) || 1
    const perpendicularDist = cross / edgeLen
    return Math.abs(perpendicularDist) <= tolerancePx ? 0 : Math.sign(perpendicularDist)
  }
  const o1 = orientation(p1, p2, p3)
  const o2 = orientation(p1, p2, p4)
  const o3 = orientation(p3, p4, p1)
  const o4 = orientation(p3, p4, p2)
  return o1 !== o2 && o3 !== o4 && o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0
}

export function polygonSelfIntersects(vertices: { x: number; y: number }[]): boolean {
  const n = vertices.length
  for (let i = 0; i < n; i++) {
    const a1 = vertices[i]
    const a2 = vertices[(i + 1) % n]
    for (let j = i + 1; j < n; j++) {
      if (j === i || j === (i + 1) % n || (j + 1) % n === i) continue
      const b1 = vertices[j]
      const b2 = vertices[(j + 1) % n]
      if (segmentsIntersect(a1, a2, b1, b2)) return true
    }
  }
  return false
}

export function worldVertices(
  localVertices: { x: number; y: number }[],
  centerRawX: number,
  centerRawY: number,
): { x: number; y: number }[] {
  return localVertices.map((v) => ({ x: centerRawX + v.x * BASE_PX_PER_METER, y: centerRawY + v.y * BASE_PX_PER_METER }))
}

export function pointInPolygon(point: { x: number; y: number }, vertices: { x: number; y: number }[]): boolean {
  let inside = false
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const vi = vertices[i]
    const vj = vertices[j]
    const crosses = vi.y > point.y !== vj.y > point.y && point.x < ((vj.x - vi.x) * (point.y - vi.y)) / (vj.y - vi.y) + vi.x
    if (crosses) inside = !inside
  }
  return inside
}

export function polygonsOverlap(a: { x: number; y: number }[], b: { x: number; y: number }[]): boolean {
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      if (segmentsIntersect(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length], OVERLAP_TOLERANCE_RAW_PX)) return true
    }
  }
  return (a.length > 0 && pointInPolygon(a[0], b)) || (b.length > 0 && pointInPolygon(b[0], a))
}

export function collectSnapCandidates(
  rooms: Room[],
  editingRoomId: string,
  editingVertices: { x: number; y: number }[],
  excludeIndices: number[],
  centerRawX: number,
  centerRawY: number,
  canvasSize: { width: number; height: number },
  positionBasis: { width: number; height: number },
): { x: number; y: number }[] {
  const candidates: { x: number; y: number }[] = []
  editingVertices.forEach((other, otherIndex) => {
    if (excludeIndices.includes(otherIndex)) return
    candidates.push({ x: centerRawX + other.x * BASE_PX_PER_METER, y: centerRawY + other.y * BASE_PX_PER_METER })
  })
  rooms.forEach((other, otherIndex) => {
    if (other.id === editingRoomId) return
    const otherPos = other.x !== null && other.y !== null ? { x: other.x, y: other.y } : defaultRoomPosition(otherIndex)
    const otherCenterRawX = fractionToRawPixel(otherPos.x, canvasSize.width, positionBasis.width)
    const otherCenterRawY = fractionToRawPixel(otherPos.y, canvasSize.height, positionBasis.height)
    candidates.push(...worldVertices(roomVertices(other), otherCenterRawX, otherCenterRawY))
  })
  return candidates
}
