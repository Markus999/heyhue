import { Fragment } from 'react'
import { BASE_PX_PER_METER } from '../lib/overviewCoords'
import { formatLength } from '../lib/units'
import type { RoomGeometry } from '../lib/overviewRoomGeometry'
import { useOverviewActions, useOverviewDisplay } from './overviewContexts'

const WALL_LABEL_MIN_SCREEN_PX = 56

interface OverviewShapeEditOverlayProps {
  shapeEditVertices: { x: number; y: number }[]
  geometry: RoomGeometry
  zoom: number
}

export function OverviewShapeEditOverlay({ shapeEditVertices, geometry, zoom }: OverviewShapeEditOverlayProps) {
  const {
    handleWallPointerDown,
    handleWallPointerMove,
    handleWallPointerFinish,
    handleAddShapeVertex,
    handleVertexPointerDown,
    handleVertexPointerMove,
    handleVertexPointerFinish,
    handleDeleteShapeVertex,
  } = useOverviewActions()
  const { unitSystem } = useOverviewDisplay()
  const { box, renderLengthM, renderWidthM, frameStyle } = geometry
  return (
    <div className="layout-room layout-room-shape-overlay" style={frameStyle}>
      {shapeEditVertices.map((vertex, i) => {
        const next = shapeEditVertices[(i + 1) % shapeEditVertices.length]
        const edgeLengthM = Math.hypot(next.x - vertex.x, next.y - vertex.y)
        const edgeLengthPx = edgeLengthM * BASE_PX_PER_METER
        const angleDeg = (Math.atan2(next.y - vertex.y, next.x - vertex.x) * 180) / Math.PI
        const midX = (vertex.x + next.x) / 2
        const midY = (vertex.y + next.y) / 2
        const perpX = edgeLengthM > 0 ? -(next.y - vertex.y) / edgeLengthM : 0
        const perpY = edgeLengthM > 0 ? (next.x - vertex.x) / edgeLengthM : 0
        const boxCenterX = (box.minX + box.maxX) / 2
        const boxCenterY = (box.minY + box.maxY) / 2
        const towardCenterX = boxCenterX - midX
        const towardCenterY = boxCenterY - midY
        const inwardSign = perpX * towardCenterX + perpY * towardCenterY >= 0 ? 1 : -1
        const labelX = midX + perpX * inwardSign * 0.3
        const labelY = midY + perpY * inwardSign * 0.3
        const showLabel = edgeLengthPx * zoom >= WALL_LABEL_MIN_SCREEN_PX
        return (
          <Fragment key={`wall-${i}`}>
            <div
              className="room-shape-wall-handle"
              title="Drag to move this wall"
              style={{
                left: (vertex.x - box.minX) * BASE_PX_PER_METER,
                top: (vertex.y - box.minY) * BASE_PX_PER_METER,
                width: edgeLengthPx,
                transform: `rotate(${angleDeg}deg)`,
              }}
              onPointerDown={(e) => handleWallPointerDown(i, (i + 1) % shapeEditVertices.length, e)}
              onPointerMove={handleWallPointerMove}
              onPointerUp={handleWallPointerFinish}
              onPointerCancel={handleWallPointerFinish}
              onClick={(e) => e.stopPropagation()}
            />
            {showLabel && (
              <span
                className="room-shape-wall-label"
                aria-hidden="true"
                style={{
                  left: `${((labelX - box.minX) / renderLengthM) * 100}%`,
                  top: `${((labelY - box.minY) / renderWidthM) * 100}%`,
                }}
              >
                {formatLength(edgeLengthM, unitSystem)}
              </span>
            )}
          </Fragment>
        )
      })}
      {shapeEditVertices.map((vertex, i) => {
        const next = shapeEditVertices[(i + 1) % shapeEditVertices.length]
        const midX = (vertex.x + next.x) / 2
        const midY = (vertex.y + next.y) / 2
        return (
          <span
            key={`edge-${i}`}
            className="room-shape-add-handle"
            title="Add a point here"
            style={{
              left: `${((midX - box.minX) / renderLengthM) * 100}%`,
              top: `${((midY - box.minY) / renderWidthM) * 100}%`,
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              handleAddShapeVertex(i)
            }}
          >
            +
          </span>
        )
      })}
      {shapeEditVertices.map((vertex, i) => (
        <span
          key={`vertex-${i}`}
          className="room-shape-vertex-handle"
          title="Drag to reshape -- double-click to remove"
          style={{
            left: `${((vertex.x - box.minX) / renderLengthM) * 100}%`,
            top: `${((vertex.y - box.minY) / renderWidthM) * 100}%`,
          }}
          onPointerDown={(e) => handleVertexPointerDown(i, e)}
          onPointerMove={handleVertexPointerMove}
          onPointerUp={handleVertexPointerFinish}
          onPointerCancel={handleVertexPointerFinish}
          onDoubleClick={(e) => {
            e.stopPropagation()
            handleDeleteShapeVertex(i)
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {shapeEditVertices.length > 3 && (
            <button
              type="button"
              className="room-shape-vertex-delete"
              title="Remove this point"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                handleDeleteShapeVertex(i)
              }}
            >
              ×
            </button>
          )}
        </span>
      ))}
    </div>
  )
}
