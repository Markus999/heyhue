import { useEffect, useRef, useState, type Dispatch, type PointerEvent, type SetStateAction } from 'react'
import type { Room } from '../api/hueRooms'
import { createFixture, deleteFixture, listFixtures, renameFixture, type Fixture } from '../api/hueFixtures'
import { setDevicePosition } from '../api/hueDevicePositions'
import { syncEntertainmentPositionsForDevice } from '../lib/entertainmentPlacement'
import { classifyFixtureLayout, forceFixtureLayout, type FixtureShape } from '../lib/fixtureLayout'
import { BASE_PX_PER_METER, DRAG_START_THRESHOLD_PX, toRawFloorPoint } from '../lib/overviewCoords'
import { roomVertices, vertexBoundingBox } from '../lib/overviewRoomGeometry'
import type { BridgeSource } from '../lib/bridgeSource'

export function useOverviewFixtures(
  source: BridgeSource,
  rooms: Room[] | null,
  positions: Record<string, { x: number; y: number }>,
  setPositions: Dispatch<SetStateAction<Record<string, { x: number; y: number }>>>,
  canvasRef: React.RefObject<HTMLDivElement | null>,
  zoom: number,
  pan: { x: number; y: number },
  stageRotated: boolean,
  isoSpinRad: number,
  isoTiltRad: number,
  setError: (message: string | null) => void,
) {
  const [fixtures, setFixtures] = useState<Fixture[]>([])
  const refreshFixtures = () => void listFixtures().then(setFixtures)
  const [fixtureDraftRoomId, setFixtureDraftRoomId] = useState<string | null>(null)
  const [fixtureDraftDeviceIds, setFixtureDraftDeviceIds] = useState<Set<string>>(new Set())
  const toggleFixtureDraftDevice = (roomId: string, deviceId: string) => {
    if (fixtureDraftRoomId !== roomId) {
      setFixtureDraftRoomId(roomId)
      setFixtureDraftDeviceIds(new Set([deviceId]))
      return
    }
    setFixtureDraftDeviceIds((prev) => {
      const next = new Set(prev)
      if (next.has(deviceId)) next.delete(deviceId)
      else next.add(deviceId)
      return next
    })
  }
  const fixtureDragRef = useRef<{
    fixtureId: string
    pointerId: number
    startRawX: number
    startRawY: number
    roomLengthPx: number
    roomWidthPx: number
    memberStart: Record<string, { x: number; y: number }>
    started: boolean
  } | null>(null)

  useEffect(refreshFixtures, [])

  const handleFixturePointerDown = (fixture: Fixture, e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const canvas = canvasRef.current
    const room = rooms?.find((r) => r.id === fixture.roomId)
    if (!canvas || !room) return
    e.stopPropagation()
    const rect = canvas.getBoundingClientRect()
    const pointerRaw = toRawFloorPoint(e.clientX, e.clientY, rect, zoom, pan, stageRotated, isoSpinRad, isoTiltRad)
    const box = vertexBoundingBox(roomVertices(room))
    const memberStart: Record<string, { x: number; y: number }> = {}
    for (const deviceId of fixture.memberDeviceIds) {
      const pos = positions[deviceId]
      if (pos) memberStart[deviceId] = pos
    }
    fixtureDragRef.current = {
      fixtureId: fixture.id,
      pointerId: e.pointerId,
      startRawX: pointerRaw.x,
      startRawY: pointerRaw.y,
      roomLengthPx: (box.maxX - box.minX) * BASE_PX_PER_METER,
      roomWidthPx: (box.maxY - box.minY) * BASE_PX_PER_METER,
      memberStart,
      started: false,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handleFixturePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const drag = fixtureDragRef.current
    const canvas = canvasRef.current
    if (!drag || drag.pointerId !== e.pointerId || !canvas) return
    const rect = canvas.getBoundingClientRect()
    const pointerRaw = toRawFloorPoint(e.clientX, e.clientY, rect, zoom, pan, stageRotated, isoSpinRad, isoTiltRad)
    const dxRaw = pointerRaw.x - drag.startRawX
    const dyRaw = pointerRaw.y - drag.startRawY
    if (!drag.started) {
      if (Math.hypot(dxRaw, dyRaw) < DRAG_START_THRESHOLD_PX / zoom) return
      drag.started = true
    }
    const dxFraction = drag.roomLengthPx > 0 ? dxRaw / drag.roomLengthPx : 0
    const dyFraction = drag.roomWidthPx > 0 ? dyRaw / drag.roomWidthPx : 0
    setPositions((prev) => {
      const next = { ...prev }
      for (const [deviceId, start] of Object.entries(drag.memberStart)) {
        next[deviceId] = {
          x: Math.min(1, Math.max(0, start.x + dxFraction)),
          y: Math.min(1, Math.max(0, start.y + dyFraction)),
        }
      }
      return next
    })
  }

  const handleFixturePointerFinish = (e: PointerEvent<HTMLDivElement>) => {
    const drag = fixtureDragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    fixtureDragRef.current = null
    if (!drag.started) return
    setPositions((current) => {
      for (const deviceId of Object.keys(drag.memberStart)) {
        const pos = current[deviceId]
        if (pos) {
          void setDevicePosition(deviceId, pos.x, pos.y)
          void syncEntertainmentPositionsForDevice(source, deviceId, pos.x, pos.y)
        }
      }
      return current
    })
  }

  const [pendingFixtureShapeChoice, setPendingFixtureShapeChoice] = useState<{ roomId: string; deviceIds: string[] } | null>(
    null,
  )

  const applyFixtureLayoutAndCreate = async (roomId: string, deviceIds: string[], forcedShape?: FixtureShape | 'skip') => {
    const room = rooms?.find((r) => r.id === roomId)
    if (room && deviceIds.length >= 3 && forcedShape !== 'skip') {
      const box = vertexBoundingBox(roomVertices(room))
      const roomWidthPx = (box.maxX - box.minX) * BASE_PX_PER_METER
      const roomHeightPx = (box.maxY - box.minY) * BASE_PX_PER_METER
      const points = deviceIds.map((id) => {
        const p = positions[id] ?? { x: 0.5, y: 0.5 }
        return { x: p.x * roomWidthPx, y: p.y * roomHeightPx }
      })
      const result = forcedShape ? { positions: forceFixtureLayout(points, forcedShape) } : classifyFixtureLayout(points)
      if (!result) {
        setPendingFixtureShapeChoice({ roomId, deviceIds })
        return
      }
      deviceIds.forEach((id, i) => {
        const snapped = result.positions[i]
        const x = Math.min(1, Math.max(0, snapped.x / roomWidthPx))
        const y = Math.min(1, Math.max(0, snapped.y / roomHeightPx))
        setPositions((prev) => ({ ...prev, [id]: { x, y } }))
        void setDevicePosition(id, x, y)
        void syncEntertainmentPositionsForDevice(source, id, x, y)
      })
    }
    setPendingFixtureShapeChoice(null)
    const existingInRoom = fixtures.filter((f) => f.roomId === roomId).length
    try {
      await createFixture(roomId, `Fixture ${existingInRoom + 1}`, deviceIds)
      refreshFixtures()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create fixture.')
    }
  }

  const handleConfirmFixtureDraft = async () => {
    if (!fixtureDraftRoomId || fixtureDraftDeviceIds.size < 1) return
    const roomId = fixtureDraftRoomId
    const deviceIds = Array.from(fixtureDraftDeviceIds)
    setFixtureDraftRoomId(null)
    setFixtureDraftDeviceIds(new Set())
    await applyFixtureLayoutAndCreate(roomId, deviceIds)
  }

  const handleChooseFixtureShape = async (shape: FixtureShape | 'skip') => {
    if (!pendingFixtureShapeChoice) return
    const { roomId, deviceIds } = pendingFixtureShapeChoice
    await applyFixtureLayoutAndCreate(roomId, deviceIds, shape)
  }

  const handleUngroupFixture = async (fixtureId: string) => {
    try {
      await deleteFixture(fixtureId)
      refreshFixtures()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove fixture.')
    }
  }

  const handleRenameFixture = async (fixtureId: string, name: string) => {
    await renameFixture(fixtureId, name)
    refreshFixtures()
  }

  return {
    fixtures,
    refreshFixtures,
    fixtureDraftRoomId,
    setFixtureDraftRoomId,
    fixtureDraftDeviceIds,
    setFixtureDraftDeviceIds,
    toggleFixtureDraftDevice,
    handleFixturePointerDown,
    handleFixturePointerMove,
    handleFixturePointerFinish,
    pendingFixtureShapeChoice,
    handleConfirmFixtureDraft,
    handleChooseFixtureShape,
    handleUngroupFixture,
    handleRenameFixture,
  }
}
