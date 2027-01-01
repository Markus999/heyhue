import { useRef, useState, type Dispatch, type PointerEvent, type SetStateAction } from 'react'
import type { Room } from '../api/hueRooms'
import type { Fixture } from '../api/hueFixtures'
import { setDeviceHeight } from '../api/hueDevicePositions'
import { BASE_PX_PER_METER, DEFAULT_WALL_HEIGHT_M } from '../lib/overviewCoords'

export function useOverviewHeightDrag(
  fixtures: Fixture[],
  heights: Record<string, number>,
  setHeights: Dispatch<SetStateAction<Record<string, number>>>,
  zoom: number,
  isoTiltRad: number,
) {
  const [heightDragDeviceId, setHeightDragDeviceId] = useState<string | null>(null)
  const heightDragRef = useRef<{
    deviceId: string
    pointerId: number
    startClientY: number
    startHeightM: number
    maxHeightM: number
    fellowStartHeightMByDeviceId: Record<string, number>
  } | null>(null)

  const handleHeightDragPointerDown = (deviceId: string, room: Room, e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.stopPropagation()
    const fellowIds = (fixtures.find((f) => f.memberDeviceIds.includes(deviceId))?.memberDeviceIds ?? []).filter((id) => id !== deviceId)
    const fellowStartHeightMByDeviceId: Record<string, number> = {}
    for (const id of fellowIds) fellowStartHeightMByDeviceId[id] = heights[id] ?? 0
    heightDragRef.current = {
      deviceId,
      pointerId: e.pointerId,
      startClientY: e.clientY,
      startHeightM: heights[deviceId] ?? 0,
      maxHeightM: room.heightM ?? DEFAULT_WALL_HEIGHT_M,
      fellowStartHeightMByDeviceId,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handleHeightDragPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const drag = heightDragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    const sinTilt = Math.sin(isoTiltRad)
    if (Math.abs(sinTilt) < 0.01) return
    const dScreenY = e.clientY - drag.startClientY
    const dRawPx = -dScreenY / (zoom * sinTilt)
    const dMeters = dRawPx / BASE_PX_PER_METER
    const nextHeightM = Math.min(drag.maxHeightM, Math.max(0, drag.startHeightM + dMeters))
    setHeights((prev) => {
      const next = { ...prev, [drag.deviceId]: nextHeightM }
      for (const [id, startHeightM] of Object.entries(drag.fellowStartHeightMByDeviceId)) {
        next[id] = Math.min(drag.maxHeightM, Math.max(0, startHeightM + dMeters))
      }
      return next
    })
  }

  const handleHeightDragPointerFinish = (e: PointerEvent<HTMLDivElement>) => {
    const drag = heightDragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    heightDragRef.current = null
    setHeights((current) => {
      const value = current[drag.deviceId]
      if (value !== undefined) void setDeviceHeight(drag.deviceId, value)
      for (const id of Object.keys(drag.fellowStartHeightMByDeviceId)) {
        const fellowValue = current[id]
        if (fellowValue !== undefined) void setDeviceHeight(id, fellowValue)
      }
      return current
    })
    setHeightDragDeviceId(null)
  }

  return { heightDragDeviceId, setHeightDragDeviceId, handleHeightDragPointerDown, handleHeightDragPointerMove, handleHeightDragPointerFinish }
}
