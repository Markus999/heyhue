import type { DragEvent } from 'react'
import type { Room } from '../api/hueRooms'
import type { RoomDevice } from '../lib/overviewTypes'

interface DeviceHoverToolboxProps {
  hoverToolbox: { device: RoomDevice; room: Room; left: number; top: number } | null
  view3D: boolean
  isHeightDragging: boolean
  onMouseEnter: () => void
  onMouseLeave: () => void
  onMoveDragStart: (e: DragEvent<HTMLButtonElement>) => void
  onMoveDragEnd: () => void
  onMoveClick: () => void
  onHeightClick: () => void
}

export function DeviceHoverToolbox({
  hoverToolbox,
  view3D,
  isHeightDragging,
  onMouseEnter,
  onMouseLeave,
  onMoveDragStart,
  onMoveDragEnd,
  onMoveClick,
  onHeightClick,
}: DeviceHoverToolboxProps) {
  if (!hoverToolbox) return null

  return (
    <div
      className="room-device-toolbox room-device-toolbox-detached"
      style={{ left: hoverToolbox.left, top: hoverToolbox.top }}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        className="room-device-toolbox-move"
        title={view3D ? 'Switch to 2D to move' : 'Drag to reposition'}
        draggable={!view3D}
        onDragStart={
          view3D
            ? undefined
            : (e) => {
                e.stopPropagation()
                onMoveDragStart(e)
              }
        }
        onDragEnd={view3D ? undefined : onMoveDragEnd}
        onClick={(e) => {
          e.stopPropagation()
          onMoveClick()
        }}
      >
        <svg className="room-device-toolbox-move-icon" viewBox="0 0 32 32" aria-hidden="true">
          <line x1="16" y1="16" x2="16" y2="8" stroke="currentColor" strokeWidth="2.5" />
          <polygon points="16,1 10,9 22,9" fill="currentColor" />
          <line x1="16" y1="16" x2="16" y2="24" stroke="currentColor" strokeWidth="2.5" />
          <polygon points="16,31 10,23 22,23" fill="currentColor" />
          <line x1="16" y1="16" x2="8" y2="16" stroke="currentColor" strokeWidth="2.5" />
          <polygon points="1,16 9,10 9,22" fill="currentColor" />
          <line x1="16" y1="16" x2="24" y2="16" stroke="currentColor" strokeWidth="2.5" />
          <polygon points="31,16 23,10 23,22" fill="currentColor" />
        </svg>
      </button>
      <button
        type="button"
        className={`room-device-toolbox-height${isHeightDragging ? ' active' : ''}`}
        title="Adjust height (3D view)"
        onClick={(e) => {
          e.stopPropagation()
          onHeightClick()
        }}
      >
        <svg className="room-device-toolbox-height-icon" viewBox="0 0 32 32" aria-hidden="true">
          <line x1="16" y1="6" x2="16" y2="26" stroke="currentColor" strokeWidth="2.5" />
          <polygon points="16,1 10,9 22,9" fill="currentColor" />
          <polygon points="16,31 10,23 22,23" fill="currentColor" />
        </svg>
      </button>
    </div>
  )
}
