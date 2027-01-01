import type { Room } from '../api/hueRooms'
import { BASE_PX_PER_METER, defaultRoomPosition } from '../lib/overviewCoords'
import { roomVertices, vertexBoundingBox } from '../lib/overviewRoomGeometry'

interface OverviewRoomOutlineProps {
  room: Room
  roomIndex: number
  positionBasis: { width: number; height: number }
  roomDragPos: { roomId: string; x: number; y: number } | null
  shapeEditRoomId: string | null
  shapeEditVertices: { x: number; y: number }[] | null
  selectedId: string | null
  shapeEditOverlapRoomIds: Set<string>
}

export function OverviewRoomOutline({
  room,
  roomIndex,
  positionBasis,
  roomDragPos,
  shapeEditRoomId,
  shapeEditVertices,
  selectedId,
  shapeEditOverlapRoomIds,
}: OverviewRoomOutlineProps) {
  const defaultPos = defaultRoomPosition(roomIndex)
  const storedPos = room.x !== null && room.y !== null ? { x: room.x, y: room.y } : defaultPos
  const isBeingDragged = roomDragPos?.roomId === room.id
  const roomPos = isBeingDragged ? { x: roomDragPos.x, y: roomDragPos.y } : storedPos
  const liveVertices = shapeEditRoomId === room.id && shapeEditVertices ? shapeEditVertices : roomVertices(room)
  const box = vertexBoundingBox(liveVertices)
  const renderLengthM = box.maxX - box.minX
  const renderWidthM = box.maxY - box.minY
  const liveCenterShiftX = (box.minX + box.maxX) / 2
  const liveCenterShiftY = (box.minY + box.maxY) / 2
  return (
    <svg
      className={`room-outline${room.id === selectedId ? ' room-outline-selected' : ''}`}
      aria-hidden="true"
      style={{
        left: `calc(50% + ${(roomPos.x - 0.5) * positionBasis.width + liveCenterShiftX * BASE_PX_PER_METER}px)`,
        top: `calc(50% + ${(roomPos.y - 0.5) * positionBasis.height + liveCenterShiftY * BASE_PX_PER_METER}px)`,
        width: renderLengthM * BASE_PX_PER_METER,
        height: renderWidthM * BASE_PX_PER_METER,
      }}
      viewBox={`0 0 ${renderLengthM * BASE_PX_PER_METER} ${renderWidthM * BASE_PX_PER_METER}`}
      preserveAspectRatio="none"
    >
      <polygon
        points={liveVertices.map((v) => `${(v.x - box.minX) * BASE_PX_PER_METER},${(v.y - box.minY) * BASE_PX_PER_METER}`).join(' ')}
        fill="none"
        stroke={shapeEditOverlapRoomIds.has(room.id) ? '#f59e0b' : 'var(--accent)'}
        strokeWidth={room.id === selectedId ? 2 : 1}
        strokeDasharray={shapeEditOverlapRoomIds.has(room.id) ? '6 4' : undefined}
      />
    </svg>
  )
}
