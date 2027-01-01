import type { Room } from '../api/hueRooms'
import type { Fixture } from '../api/hueFixtures'
import { BASE_PX_PER_METER } from '../lib/overviewCoords'
import { fixtureBubbleBox, type RoomGeometry } from '../lib/overviewRoomGeometry'
import { useOverviewActions, useOverviewDisplay, useOverviewInteraction } from './overviewContexts'

interface OverviewFixtureBubbleProps {
  fixture: Fixture
  positions: Record<string, { x: number; y: number }>
  geometry: RoomGeometry
  heights: Record<string, number>
  isDimmed: boolean
}

export function OverviewFixtureBubble({ fixture, positions, geometry, heights, isDimmed }: OverviewFixtureBubbleProps) {
  const { handleFixturePointerDown, handleFixturePointerMove, handleFixturePointerFinish } = useOverviewActions()
  const { hideFixtures, wallsRisen } = useOverviewDisplay()
  const { heightDragDeviceId } = useOverviewInteraction()
  if (hideFixtures) return null
  const memberPositions = fixture.memberDeviceIds
    .map((id) => positions[id])
    .filter((p): p is { x: number; y: number } => Boolean(p))
  const bubbleBox = fixtureBubbleBox(memberPositions, geometry.renderLengthM * BASE_PX_PER_METER, geometry.renderWidthM * BASE_PX_PER_METER, 16)
  if (!bubbleBox) return null
  const isAnyMemberHeightDragging = heightDragDeviceId !== null && fixture.memberDeviceIds.includes(heightDragDeviceId)
  const fixtureRiseM =
    isAnyMemberHeightDragging || wallsRisen ? Math.max(0, ...fixture.memberDeviceIds.map((id) => heights[id] ?? 0)) : 0
  return (
    <div
      className={`room-fixture-bubble${isDimmed ? ' room-device-icon-dimmed' : ''}`}
      title={`${fixture.name} -- drag to move together`}
      style={{
        left: `${bubbleBox.left}%`,
        top: `${bubbleBox.top}%`,
        width: `${bubbleBox.width}%`,
        height: `${bubbleBox.height}%`,
        transform: `translateZ(${fixtureRiseM * BASE_PX_PER_METER}px)`,
        transition: isAnyMemberHeightDragging ? 'none' : 'transform 0.5s ease-out',
      }}
      onPointerDown={(e) => handleFixturePointerDown(fixture, e)}
      onPointerMove={handleFixturePointerMove}
      onPointerUp={handleFixturePointerFinish}
      onPointerCancel={handleFixturePointerFinish}
    />
  )
}

interface OverviewFixtureDraftBubbleProps {
  forOverlay: boolean
  room: Room
  overlayDeviceIds: Set<string>
  positions: Record<string, { x: number; y: number }>
  geometry: RoomGeometry
  heights: Record<string, number>
}

export function OverviewFixtureDraftBubble({ forOverlay, room, overlayDeviceIds, positions, geometry, heights }: OverviewFixtureDraftBubbleProps) {
  const { handleConfirmFixtureDraft } = useOverviewActions()
  const { wallsRisen } = useOverviewDisplay()
  const { fixtureDraftRoomId, fixtureDraftDeviceIds, heightDragDeviceId } = useOverviewInteraction()
  if (fixtureDraftRoomId !== room.id || fixtureDraftDeviceIds.size < 1) return null
  const draftIds = Array.from(fixtureDraftDeviceIds)
  if (draftIds.some((id) => overlayDeviceIds.has(id)) !== forOverlay) return null
  const draftPositions = draftIds.map((id) => positions[id]).filter((p): p is { x: number; y: number } => Boolean(p))
  const bubbleBox = fixtureBubbleBox(draftPositions, geometry.renderLengthM * BASE_PX_PER_METER, geometry.renderWidthM * BASE_PX_PER_METER, 16)
  if (!bubbleBox) return null
  const isAnyDraftMemberHeightDragging = heightDragDeviceId !== null && fixtureDraftDeviceIds.has(heightDragDeviceId)
  const draftRiseM = isAnyDraftMemberHeightDragging || wallsRisen ? Math.max(0, ...draftIds.map((id) => heights[id] ?? 0)) : 0
  return (
    <div
      className="room-fixture-bubble room-fixture-draft"
      style={{
        left: `${bubbleBox.left}%`,
        top: `${bubbleBox.top}%`,
        width: `${bubbleBox.width}%`,
        height: `${bubbleBox.height}%`,
        transform: `translateZ(${draftRiseM * BASE_PX_PER_METER}px)`,
        transition: isAnyDraftMemberHeightDragging ? 'none' : 'transform 0.5s ease-out',
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        className="room-fixture-confirm"
        title="Confirm fixture"
        onClick={(e) => {
          e.stopPropagation()
          void handleConfirmFixtureDraft()
        }}
      >
        ✓
      </button>
    </div>
  )
}
