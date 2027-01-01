import { useRef, useState, type Dispatch, type PointerEvent, type SetStateAction } from 'react'
import { updateRoomPosition, type Room } from '../api/hueRooms'
import { BASE_PX_PER_METER, computeSnapDelta, defaultRoomPosition, DRAG_START_THRESHOLD_PX, fractionToRawPixel, rawPixelToFraction, SNAP_THRESHOLD_PX, toRawFloorPoint } from '../lib/overviewCoords'

export function useOverviewRoomDrag(
  canvasRef: React.RefObject<HTMLDivElement | null>,
  positionBasis: { width: number; height: number } | null,
  zoom: number,
  pan: { x: number; y: number },
  stageRotated: boolean,
  isoSpinRad: number,
  isoTiltRad: number,
  rooms: Room[] | null,
  setRooms: Dispatch<SetStateAction<Room[] | null>>,
  setError: (message: string | null) => void,
  suppressRoomClickRef: React.MutableRefObject<boolean>,
) {
  const [roomDragPos, setRoomDragPos] = useState<{ roomId: string; x: number; y: number } | null>(null)
  const roomPointerDragRef = useRef<{
    roomId: string
    pointerId: number
    startClientX: number
    startClientY: number
    grabOffsetX: number
    grabOffsetY: number
    started: boolean
  } | null>(null)

  const handleRoomPointerDown = (room: Room, roomPos: { x: number; y: number }, e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const canvas = canvasRef.current
    if (!canvas || !positionBasis) return
    const rect = canvas.getBoundingClientRect()
    const pointerRaw = toRawFloorPoint(e.clientX, e.clientY, rect, zoom, pan, stageRotated, isoSpinRad, isoTiltRad)
    roomPointerDragRef.current = {
      roomId: room.id,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      grabOffsetX: fractionToRawPixel(roomPos.x, rect.width, positionBasis.width) - pointerRaw.x,
      grabOffsetY: fractionToRawPixel(roomPos.y, rect.height, positionBasis.height) - pointerRaw.y,
      started: false,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handleRoomPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const drag = roomPointerDragRef.current
    const canvas = canvasRef.current
    if (!drag || drag.pointerId !== e.pointerId || !canvas || !positionBasis) return

    if (!drag.started) {
      if (Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY) < DRAG_START_THRESHOLD_PX) return
      drag.started = true
      suppressRoomClickRef.current = true
    }

    const rect = canvas.getBoundingClientRect()
    const pointerRaw = toRawFloorPoint(e.clientX, e.clientY, rect, zoom, pan, stageRotated, isoSpinRad, isoTiltRad)
    let centerX = pointerRaw.x + drag.grabOffsetX
    let centerY = pointerRaw.y + drag.grabOffsetY

    const room = rooms?.find((r) => r.id === drag.roomId)
    if (room) {
      const halfWidth = (room.lengthM * BASE_PX_PER_METER) / 2
      const halfHeight = (room.widthM * BASE_PX_PER_METER) / 2
      const rawThreshold = SNAP_THRESHOLD_PX / zoom
      const othersX: { low: number; high: number }[] = []
      const othersY: { low: number; high: number }[] = []
      ;(rooms ?? []).forEach((other, otherIndex) => {
        if (other.id === room.id) return
        const otherPos =
          other.x !== null && other.y !== null ? { x: other.x, y: other.y } : defaultRoomPosition(otherIndex)
        const otherCenterX = fractionToRawPixel(otherPos.x, rect.width, positionBasis.width)
        const otherCenterY = fractionToRawPixel(otherPos.y, rect.height, positionBasis.height)
        const otherHalfWidth = (other.lengthM * BASE_PX_PER_METER) / 2
        const otherHalfHeight = (other.widthM * BASE_PX_PER_METER) / 2
        othersX.push({ low: otherCenterX - otherHalfWidth, high: otherCenterX + otherHalfWidth })
        othersY.push({ low: otherCenterY - otherHalfHeight, high: otherCenterY + otherHalfHeight })
      })
      centerX += computeSnapDelta(centerX - halfWidth, centerX + halfWidth, othersX, rawThreshold)
      centerY += computeSnapDelta(centerY - halfHeight, centerY + halfHeight, othersY, rawThreshold)
    }

    setRoomDragPos({
      roomId: drag.roomId,
      x: rawPixelToFraction(centerX, rect.width, positionBasis.width),
      y: rawPixelToFraction(centerY, rect.height, positionBasis.height),
    })
  }

  const handleRoomPointerFinish = (e: PointerEvent<HTMLDivElement>) => {
    const drag = roomPointerDragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    roomPointerDragRef.current = null
    if (drag.started) {
      setTimeout(() => {
        suppressRoomClickRef.current = false
      }, 0)
    }
    setRoomDragPos((current) => {
      if (drag.started && current && current.roomId === drag.roomId) {
        setRooms((prev) => (prev ?? []).map((r) => (r.id === drag.roomId ? { ...r, x: current.x, y: current.y } : r)))
        void updateRoomPosition(drag.roomId, current.x, current.y).catch((err) =>
          setError(err instanceof Error ? err.message : 'Failed to save room position.'),
        )
      }
      return null
    })
  }

  return { roomDragPos, handleRoomPointerDown, handleRoomPointerMove, handleRoomPointerFinish }
}
