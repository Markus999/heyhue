import { Fragment } from 'react'
import type { Room } from '../api/hueRooms'
import type { Fixture } from '../api/hueFixtures'
import { BASE_PX_PER_METER, DEFAULT_WALL_HEIGHT_M } from '../lib/overviewCoords'
import { clipPathForVertices, computeRoomGeometry, roomClipPath } from '../lib/overviewRoomGeometry'
import type { RoomBackground, RoomDevice } from '../lib/overviewTypes'
import { PowerSwitch } from './PowerSwitch'
import { RoomMusicBackground } from './RoomMusicBackground'
import { OverviewShapeEditOverlay } from './OverviewShapeEditOverlay'
import { OverviewRoomWalls } from './OverviewRoomWalls'
import { OverviewFixtureBubble, OverviewFixtureDraftBubble } from './OverviewFixtureBubbles'
import { OverviewCanvasDevice } from './OverviewCanvasDevice'
import { useOverviewActions, useOverviewDisplay, useOverviewInteraction } from './overviewContexts'

interface OverviewRoomProps {
  room: Room
  roomIndex: number
  isDesktop: boolean
  isDimmed: boolean
  roomDragPos: { roomId: string; x: number; y: number } | null
  shapeEditRoomId: string | null
  shapeEditVertices: { x: number; y: number }[] | null
  positionBasis: { width: number; height: number }
  positions: Record<string, { x: number; y: number }>
  heights: Record<string, number>
  devicesByBridgeRoomId: Map<string, RoomDevice[]>
  groupedLightId: string | undefined
  roomIsOn: boolean
  roomHasRealLight: boolean
  roomTemperature: number | undefined
  roomAverageColor: RoomBackground | null
  zoom: number
}

export function OverviewRoom({
  room,
  roomIndex,
  isDesktop,
  isDimmed,
  roomDragPos,
  shapeEditRoomId,
  shapeEditVertices,
  positionBasis,
  positions,
  heights,
  devicesByBridgeRoomId,
  groupedLightId,
  roomIsOn,
  roomHasRealLight,
  roomTemperature,
  roomAverageColor,
  zoom,
}: OverviewRoomProps) {
  const {
    toggleSelectRoom,
    handleRoomPointerDown,
    handleRoomPointerMove,
    handleRoomPointerFinish,
    handleDrop,
    handleTogglePower,
    setScenePickerBridgeRoomId,
    setDragOverRoomId,
    shapeEditRoomRef,
    suppressRoomClickRef,
  } = useOverviewActions()
  const { stageRotated, hideWalls, hideRoomNames, hideTemperature, musicAreaLightIds, roomBackgroundMode, hiddenCategories, sortedSceneFamilies, sortedHeyHueScenes } = useOverviewDisplay()
  const { heightDragDeviceId, fixtures, dragging, dragOverRoomId, selectedId, editMode } = useOverviewInteraction()

  const geometry = computeRoomGeometry(room, roomIndex, roomDragPos, shapeEditRoomId, shapeEditVertices, positionBasis)
  const { storedPos, isBeingDragged, isShapeEditing, box, frameStyle } = geometry
  const roomDevices = room.bridgeRoomId ? (devicesByBridgeRoomId.get(room.bridgeRoomId) ?? []) : []
  const placedRoomDevices = roomDevices.filter((device) => positions[device.id])
  const overlayDeviceIds = stageRotated
    ? new Set(placedRoomDevices.filter((d) => (heights[d.id] ?? 0) > 0 || heightDragDeviceId === d.id).map((d) => d.id))
    : new Set<string>()
  const wallHeightPx = (room.heightM ?? DEFAULT_WALL_HEIGHT_M) * BASE_PX_PER_METER
  const dropClass = dragOverRoomId === room.id ? (dragging?.fromBridgeRoomId === room.bridgeRoomId ? ' drop-same' : ' drop-other') : ''
  const renderDeviceOnCanvas = (device: RoomDevice) => (
    <OverviewCanvasDevice key={device.id} device={device} room={room} isDimmed={isDimmed} pos={positions[device.id]} storedHeightM={heights[device.id]} />
  )
  const renderFixtureBubble = (fixture: Fixture) => <OverviewFixtureBubble key={fixture.id} fixture={fixture} positions={positions} geometry={geometry} heights={heights} isDimmed={isDimmed} />
  const renderFixtureDraftBubble = (forOverlay: boolean) => (
    <OverviewFixtureDraftBubble forOverlay={forOverlay} room={room} overlayDeviceIds={overlayDeviceIds} positions={positions} geometry={geometry} heights={heights} />
  )

  return (
    <Fragment>
      <div
        ref={isShapeEditing ? shapeEditRoomRef : undefined}
        role="button"
        tabIndex={0}
        className={`layout-room${room.id === selectedId ? ' selected' : ''}${dropClass}${isBeingDragged ? ' dragging' : ''}${editMode ? ' edit-mode' : ''}${roomAverageColor?.striped ? ' layout-room-powered-no-color' : ''}${isDimmed ? ' layout-room-dimmed' : ''}`}
        style={{
          ...frameStyle,
          clipPath: isShapeEditing && shapeEditVertices ? clipPathForVertices(shapeEditVertices, box) : roomClipPath(room),
          ...(roomAverageColor &&
            !roomAverageColor.striped && {
              backgroundImage: roomAverageColor.backgroundImage,
              color: roomAverageColor.textColor,
            }),
        }}
        onClick={() => {
          if (!isDesktop) return
          if (suppressRoomClickRef.current) {
            suppressRoomClickRef.current = false
            return
          }
          toggleSelectRoom(room)
        }}
        onKeyDown={(e) => {
          if (!isDesktop) return
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            toggleSelectRoom(room)
          }
        }}
        onPointerDown={(e) => {
          if (isDesktop && editMode && !isShapeEditing) handleRoomPointerDown(room, storedPos, e)
        }}
        onPointerMove={handleRoomPointerMove}
        onPointerUp={handleRoomPointerFinish}
        onPointerCancel={handleRoomPointerFinish}
        onDragOver={(e) => {
          if (!dragging) return
          e.preventDefault()
          setDragOverRoomId(room.id)
        }}
        onDrop={(e) => void handleDrop(room, e)}
      >
        {!isShapeEditing && roomDevices.some((d) => d.lightId && musicAreaLightIds.has(d.lightId)) && (
          <RoomMusicBackground
            mode={roomBackgroundMode}
            terrainTargets={roomDevices
              .filter((d): d is typeof d & { lightId: string } => d.lightId !== null)
              .map((d) => {
                const pos = positions[d.id]
                return pos ? { lightId: d.lightId, x: (pos.x - 0.5) * 2, z: (pos.y - 0.5) * 2 } : null
              })
              .filter((t): t is { lightId: string; x: number; z: number } => t !== null)}
          />
        )}
        {groupedLightId && !isShapeEditing && (
          <div
            className="room-controls"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            <PowerSwitch on={roomIsOn} onToggle={(next) => handleTogglePower(room, next)} />
            {roomHasRealLight && (
              <button
                type="button"
                className="room-scene-select"
                disabled={!room.bridgeRoomId || (sortedSceneFamilies.length === 0 && sortedHeyHueScenes.length === 0)}
                title="Activate a scene"
                onClick={() => room.bridgeRoomId && setScenePickerBridgeRoomId(room.bridgeRoomId)}
              >
                🎬
              </button>
            )}
          </div>
        )}
        {!hideRoomNames && <span className="layout-room-name">{room.name}</span>}
        {!hideTemperature && roomTemperature !== undefined && <span className="layout-room-temperature">@ {roomTemperature.toFixed(1)}°C</span>}
        {fixtures.filter((f) => f.roomId === room.id && !f.memberDeviceIds.some((id) => overlayDeviceIds.has(id))).map(renderFixtureBubble)}
        {renderFixtureDraftBubble(false)}
        {placedRoomDevices.filter((device) => !overlayDeviceIds.has(device.id) && !hiddenCategories.has(device.category)).map(renderDeviceOnCanvas)}
      </div>
      {stageRotated && !hideWalls && <OverviewRoomWalls room={room} isDimmed={isDimmed} geometry={geometry} wallHeightPx={wallHeightPx} />}
      {stageRotated && overlayDeviceIds.size > 0 && (
        <div className="layout-room room-height-overlay" style={frameStyle}>
          {fixtures.filter((f) => f.roomId === room.id && f.memberDeviceIds.some((id) => overlayDeviceIds.has(id))).map(renderFixtureBubble)}
          {renderFixtureDraftBubble(true)}
          {placedRoomDevices.filter((device) => overlayDeviceIds.has(device.id) && !hiddenCategories.has(device.category)).map(renderDeviceOnCanvas)}
        </div>
      )}
      {isShapeEditing && shapeEditVertices && <OverviewShapeEditOverlay shapeEditVertices={shapeEditVertices} geometry={geometry} zoom={zoom} />}
    </Fragment>
  )
}
