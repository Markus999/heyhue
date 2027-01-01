import type { CSSProperties } from 'react'
import type { Room } from '../api/hueRooms'
import { BASE_PX_PER_METER } from '../lib/overviewCoords'
import type { RoomGeometry } from '../lib/overviewRoomGeometry'
import { useOverviewDisplay } from './overviewContexts'

interface OverviewRoomWallsProps {
  room: Room
  isDimmed: boolean
  geometry: RoomGeometry
  wallHeightPx: number
}

export function OverviewRoomWalls({ room, isDimmed, geometry, wallHeightPx }: OverviewRoomWallsProps) {
  const { wallsRisen } = useOverviewDisplay()
  const { liveVertices, box, frameStyle } = geometry
  const vertexCount = liveVertices.length
  return (
    <div className={`layout-room room-walls-overlay${isDimmed ? ' layout-room-dimmed' : ''}`} aria-hidden="true" style={frameStyle}>
      <div
        className="room-walls"
        style={
          {
            '--wall-height': `${wallHeightPx}px`,
            '--wall-top-alpha': room.heightM !== null ? 0.16 : 0,
            '--wall-rise': wallsRisen ? 1 : 0,
          } as CSSProperties
        }
      >
        {liveVertices.map((vertex, i) => {
          const next = liveVertices[(i + 1) % vertexCount]
          const leftPx = (vertex.x - box.minX) * BASE_PX_PER_METER
          const topPx = (vertex.y - box.minY) * BASE_PX_PER_METER
          const nextLeftPx = (next.x - box.minX) * BASE_PX_PER_METER
          const nextTopPx = (next.y - box.minY) * BASE_PX_PER_METER
          const edgeLengthPx = Math.hypot(nextLeftPx - leftPx, nextTopPx - topPx)
          const edgeAngleDeg = (Math.atan2(nextTopPx - topPx, nextLeftPx - leftPx) * 180) / Math.PI
          return (
            <div
              key={i}
              className="room-wall"
              style={{
                left: leftPx,
                top: topPx,
                width: edgeLengthPx,
                transformOrigin: 'top left',
                transform: `rotateZ(${edgeAngleDeg}deg) rotateX(90deg) scaleY(var(--wall-rise, 0))`,
              }}
            />
          )
        })}
      </div>
    </div>
  )
}
