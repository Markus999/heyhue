import type { Room } from '../api/hueRooms'
import { BASE_PX_PER_METER, clampZoom, DEFAULT_WALL_HEIGHT_M, defaultRoomPosition, FIT_FRACTION, fractionToRawPixel, projectIsometric } from './overviewCoords'
import { roomVertices } from './overviewRoomGeometry'

export function computeRoomsBoundingBox(
  rooms: Room[],
  canvasSize: { width: number; height: number },
  positionBasis: { width: number; height: number },
): { minLeft: number; maxRight: number; minTop: number; maxBottom: number } | null {
  if (rooms.length === 0) return null
  let minLeft = Infinity
  let maxRight = -Infinity
  let minTop = Infinity
  let maxBottom = -Infinity
  rooms.forEach((room, index) => {
    const pos = room.x !== null && room.y !== null ? { x: room.x, y: room.y } : defaultRoomPosition(index)
    const centerX = fractionToRawPixel(pos.x, canvasSize.width, positionBasis.width)
    const centerY = fractionToRawPixel(pos.y, canvasSize.height, positionBasis.height)
    const halfWidth = (room.lengthM * BASE_PX_PER_METER) / 2
    const halfHeight = (room.widthM * BASE_PX_PER_METER) / 2
    minLeft = Math.min(minLeft, centerX - halfWidth)
    maxRight = Math.max(maxRight, centerX + halfWidth)
    minTop = Math.min(minTop, centerY - halfHeight)
    maxBottom = Math.max(maxBottom, centerY + halfHeight)
  })
  if (maxRight <= minLeft || maxBottom <= minTop) return null
  return { minLeft, maxRight, minTop, maxBottom }
}

export function computeFitView(
  rooms: Room[],
  canvasSize: { width: number; height: number },
  positionBasis: { width: number; height: number },
): { zoom: number; pan: { x: number; y: number } } {
  const noFit = { zoom: 1, pan: { x: 0, y: 0 } }
  const box = computeRoomsBoundingBox(rooms, canvasSize, positionBasis)
  if (!box) return noFit
  const { minLeft, maxRight, minTop, maxBottom } = box

  const boundingWidth = maxRight - minLeft
  const boundingHeight = maxBottom - minTop
  const widthZoom = (canvasSize.width * FIT_FRACTION) / boundingWidth
  const heightZoom = (canvasSize.height * FIT_FRACTION) / boundingHeight
  const zoom = clampZoom(Math.min(widthZoom, heightZoom))

  const halfCanvasWidth = canvasSize.width / 2
  const halfCanvasHeight = canvasSize.height / 2
  const contentCenterX = (minLeft + maxRight) / 2
  const contentCenterY = (minTop + maxBottom) / 2
  const pan = {
    x: zoom * (halfCanvasWidth - contentCenterX),
    y: zoom * (halfCanvasHeight - contentCenterY),
  }
  return { zoom, pan }
}

export function computeIsometricBoundingBox(
  rooms: Room[],
  canvasSize: { width: number; height: number },
  positionBasis: { width: number; height: number },
  spinRad: number,
  tiltRad: number,
): { minLeft: number; maxRight: number; minTop: number; maxBottom: number } | null {
  if (rooms.length === 0) return null
  const centerX = canvasSize.width / 2
  const centerY = canvasSize.height / 2
  let minLeft = Infinity
  let maxRight = -Infinity
  let minTop = Infinity
  let maxBottom = -Infinity
  rooms.forEach((room, index) => {
    const pos = room.x !== null && room.y !== null ? { x: room.x, y: room.y } : defaultRoomPosition(index)
    const roomCenterX = fractionToRawPixel(pos.x, canvasSize.width, positionBasis.width) - centerX
    const roomCenterY = fractionToRawPixel(pos.y, canvasSize.height, positionBasis.height) - centerY
    const wallHeightPx = (room.heightM ?? DEFAULT_WALL_HEIGHT_M) * BASE_PX_PER_METER
    for (const vertex of roomVertices(room)) {
      const dx = vertex.x * BASE_PX_PER_METER
      const dy = vertex.y * BASE_PX_PER_METER
      for (const z of [0, wallHeightPx]) {
        const projected = projectIsometric(roomCenterX + dx, roomCenterY + dy, z, spinRad, tiltRad)
        minLeft = Math.min(minLeft, projected.x)
        maxRight = Math.max(maxRight, projected.x)
        minTop = Math.min(minTop, projected.y)
        maxBottom = Math.max(maxBottom, projected.y)
      }
    }
  })
  if (maxRight <= minLeft || maxBottom <= minTop) return null
  return { minLeft, maxRight, minTop, maxBottom }
}

export function computeIsometricFitView(
  rooms: Room[],
  canvasSize: { width: number; height: number },
  positionBasis: { width: number; height: number },
  spinRad: number,
  tiltRad: number,
): { zoom: number; pan: { x: number; y: number } } {
  const noFit = { zoom: 1, pan: { x: 0, y: 0 } }
  const box = computeIsometricBoundingBox(rooms, canvasSize, positionBasis, spinRad, tiltRad)
  if (!box) return noFit
  const { minLeft, maxRight, minTop, maxBottom } = box

  const boundingWidth = maxRight - minLeft
  const boundingHeight = maxBottom - minTop
  const widthZoom = (canvasSize.width * FIT_FRACTION) / boundingWidth
  const heightZoom = (canvasSize.height * FIT_FRACTION) / boundingHeight
  const zoom = clampZoom(Math.min(widthZoom, heightZoom))

  const contentCenterX = (minLeft + maxRight) / 2
  const contentCenterY = (minTop + maxBottom) / 2
  return { zoom, pan: { x: -zoom * contentCenterX, y: -zoom * contentCenterY } }
}

export function computeFitViewForMode(
  view3D: boolean,
  rooms: Room[],
  canvasSize: { width: number; height: number },
  positionBasis: { width: number; height: number },
  spinRad: number,
  tiltRad: number,
): { zoom: number; pan: { x: number; y: number } } {
  return view3D
    ? computeIsometricFitView(rooms, canvasSize, positionBasis, spinRad, tiltRad)
    : computeFitView(rooms, canvasSize, positionBasis)
}
