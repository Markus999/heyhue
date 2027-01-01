import type { CSSProperties, DragEvent } from 'react'
import type { Room } from '../api/hueRooms'
import type { RoomDevice } from '../lib/overviewTypes'
import { BASE_PX_PER_METER, DEFAULT_WALL_HEIGHT_M } from '../lib/overviewCoords'
import { deviceIconBackground, deviceIconShapeClass } from '../lib/overviewDeviceVisuals'
import { formatLength } from '../lib/units'
import { useOverviewActions, useOverviewDisplay, useOverviewInteraction } from './overviewContexts'

interface OverviewCanvasDeviceProps {
  device: RoomDevice
  room: Room
  isDimmed: boolean
  pos: { x: number; y: number }
  storedHeightM: number | undefined
}

export function OverviewCanvasDevice({ device, room, isDimmed, pos, storedHeightM }: OverviewCanvasDeviceProps) {
  const {
    toggleFixtureDraftDevice,
    openDeviceEditor,
    setDragging,
    setDragOverRoomId,
    setHoverToolbox,
    cancelHoverToolboxClose,
    scheduleHoverToolboxClose,
    handleHeightDragPointerDown,
    handleHeightDragPointerMove,
    handleHeightDragPointerFinish,
    canvasDragGhostRef,
  } = useOverviewActions()
  const { wallsRisen, stageRotated, view3D, isDesktop, unitSystem, unreachableBlinkDelayMs } = useOverviewDisplay()
  const { heightDragDeviceId, fixtures, fixtureDraftRoomId, fixtureDraftDeviceIds, movingDeviceId, dragging } = useOverviewInteraction()
  const heightM = storedHeightM ?? 0
  const isHeightDragging = heightDragDeviceId === device.id
  const isFellowHeightDragging =
    heightDragDeviceId !== null &&
    heightDragDeviceId !== device.id &&
    fixtures.some((f) => f.memberDeviceIds.includes(device.id) && f.memberDeviceIds.includes(heightDragDeviceId))
  const hasStoredHeight = storedHeightM !== undefined
  const riseM = isHeightDragging || wallsRisen ? heightM : 0
  const fixturePicking = fixtureDraftRoomId === room.id
  const fixtureSelected = fixturePicking && fixtureDraftDeviceIds.has(device.id)
  const fixtureIneligible = fixturePicking && fixtures.some((f) => f.memberDeviceIds.includes(device.id))
  const openEditDialog = () => openDeviceEditor(device, room)
  const startPositionDrag = (e: DragEvent<HTMLElement>) => {
    if (!room.bridgeRoomId) return
    e.stopPropagation()
    setDragging({ deviceId: device.id, fromBridgeRoomId: room.bridgeRoomId })
    e.dataTransfer.effectAllowed = 'move'
    setHoverToolbox(null)
    const ghost = canvasDragGhostRef.current
    if (ghost) {
      ghost.className = `room-device-icon room-device-drag-ghost${deviceIconShapeClass(device)}`
      ghost.style.background = deviceIconBackground(device)
      e.dataTransfer.setDragImage(ghost, 5, 5)
    }
  }
  const finishPositionDrag = () => {
    setDragging(null)
    setDragOverRoomId(null)
  }
  return (
    <span className="room-device-anchor" style={{ left: `${pos.x * 100}%`, top: `${pos.y * 100}%` }}>
      {stageRotated && (hasStoredHeight || isHeightDragging) && (
        <div
          className="room-device-shadow"
          style={{
            transform: `translate(-50%, -50%) scale(${1 + Math.min(riseM, 2.5) * 0.3})`,
            opacity: Math.max(0.4, 0.9 - riseM * 0.2),
          }}
        />
      )}
      <span
        className={`room-device-icon${fixtureSelected ? '' : deviceIconShapeClass(device)}${movingDeviceId === device.id || dragging?.deviceId === device.id ? ' moving' : ''}${device.reachable ? '' : ' unreachable'}${fixtureSelected ? ' fixture-selected' : ''}${fixtureIneligible ? ' fixture-ineligible' : ''}${fixturePicking && !fixtureSelected && !fixtureIneligible ? ' fixture-candidate' : ''}${isDimmed ? ' room-device-icon-dimmed' : ''}`}
        draggable={!view3D}
        title={device.reachable ? device.name : `${device.name} (unreachable)`}
        style={
          {
            background: deviceIconBackground(device),
            transform: `translate(-50%, -50%) translateZ(${riseM * BASE_PX_PER_METER}px)`,
            transition: isHeightDragging || isFellowHeightDragging ? 'none' : undefined,
            '--device-background': deviceIconBackground(device),
            ...(device.reachable ? {} : { animationDelay: `-${unreachableBlinkDelayMs(device.id)}ms` }),
          } as CSSProperties
        }
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          if (!isDesktop) return
          e.stopPropagation()
          if (fixtureDraftRoomId === room.id) {
            if (fixtureIneligible) return
            toggleFixtureDraftDevice(room.id, device.id)
            return
          }
          openEditDialog()
        }}
        onDragStart={startPositionDrag}
        onDragEnd={finishPositionDrag}
        onMouseEnter={(e) => {
          if (!isDesktop) return
          cancelHoverToolboxClose()
          const r = e.currentTarget.getBoundingClientRect()
          setHoverToolbox({ device, room, left: r.left + r.width / 2, top: r.top })
        }}
        onMouseLeave={() => scheduleHoverToolboxClose(device.id)}
      >
        {fixtureSelected && '✓'}
      </span>
      {stageRotated && isHeightDragging && (
        <div className="room-height-guide" style={{ height: (room.heightM ?? DEFAULT_WALL_HEIGHT_M) * BASE_PX_PER_METER }} />
      )}
      {view3D && isHeightDragging && (
        <div
          className="room-height-handle"
          style={{ transform: `translate(-50%, -50%) translateZ(${heightM * BASE_PX_PER_METER}px)` }}
          onPointerDown={(e) => handleHeightDragPointerDown(device.id, room, e)}
          onPointerMove={handleHeightDragPointerMove}
          onPointerUp={handleHeightDragPointerFinish}
          onPointerCancel={handleHeightDragPointerFinish}
        >
          <span className="room-height-label">{formatLength(heightM, unitSystem)}</span>
        </div>
      )}
    </span>
  )
}
