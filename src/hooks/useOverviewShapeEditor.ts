import { useMemo, useRef, useState, type Dispatch, type MutableRefObject, type PointerEvent, type SetStateAction } from 'react'
import { updateRoomShape, type Room } from '../api/hueRooms'
import {
  BASE_PX_PER_METER,
  defaultRoomPosition,
  fractionToRawPixel,
  rawPixelToFraction,
  SNAP_THRESHOLD_PX,
} from '../lib/overviewCoords'
import { collectSnapCandidates, polygonSelfIntersects, polygonsOverlap, roomVertices, vertexBoundingBox, worldVertices } from '../lib/overviewRoomGeometry'

export function useOverviewShapeEditor(
  rooms: Room[] | null,
  setRooms: Dispatch<SetStateAction<Room[] | null>>,
  canvasSize: { width: number; height: number } | null,
  positionBasis: { width: number; height: number } | null,
  zoom: number,
  setView3D: Dispatch<SetStateAction<boolean>>,
  selectedId: string | null,
  setEditLength: Dispatch<SetStateAction<string>>,
  setEditWidth: Dispatch<SetStateAction<string>>,
  setSaving: Dispatch<SetStateAction<boolean>>,
  setError: (message: string | null) => void,
  suppressRoomClickRef: MutableRefObject<boolean>,
) {
  const [shapeEditRoomId, setShapeEditRoomId] = useState<string | null>(null)
  const [shapeEditVertices, setShapeEditVertices] = useState<{ x: number; y: number }[] | null>(null)
  const shapeVertexDragRef = useRef<{ pointerId: number; index: number; startX: number; startY: number } | null>(null)
  const shapeWallDragRef = useRef<{
    pointerId: number
    aIndex: number
    bIndex: number
    startAX: number
    startAY: number
    startBX: number
    startBY: number
  } | null>(null)
  const shapeEditRoomRef = useRef<HTMLDivElement>(null)

  const shapeEditOverlapRoomIds = useMemo(() => {
    if (!shapeEditRoomId || !shapeEditVertices || !canvasSize || !positionBasis || !rooms) return new Set<string>()
    const editingIndex = rooms.findIndex((r) => r.id === shapeEditRoomId)
    const editingRoom = rooms[editingIndex]
    if (!editingRoom) return new Set<string>()
    const editingPos =
      editingRoom.x !== null && editingRoom.y !== null ? { x: editingRoom.x, y: editingRoom.y } : defaultRoomPosition(editingIndex)
    const editingWorld = worldVertices(
      shapeEditVertices,
      fractionToRawPixel(editingPos.x, canvasSize.width, positionBasis.width),
      fractionToRawPixel(editingPos.y, canvasSize.height, positionBasis.height),
    )
    const overlapping = new Set<string>()
    rooms.forEach((other, otherIndex) => {
      if (other.id === shapeEditRoomId) return
      const otherPos = other.x !== null && other.y !== null ? { x: other.x, y: other.y } : defaultRoomPosition(otherIndex)
      const otherWorld = worldVertices(
        roomVertices(other),
        fractionToRawPixel(otherPos.x, canvasSize.width, positionBasis.width),
        fractionToRawPixel(otherPos.y, canvasSize.height, positionBasis.height),
      )
      if (polygonsOverlap(editingWorld, otherWorld)) overlapping.add(other.id)
    })
    if (overlapping.size > 0) overlapping.add(shapeEditRoomId)
    return overlapping
  }, [shapeEditRoomId, shapeEditVertices, canvasSize, positionBasis, rooms])

  const handleEnterShapeEdit = (room: Room) => {
    setView3D(false)
    setShapeEditRoomId(room.id)
    setShapeEditVertices(roomVertices(room))
  }

  const commitShapeEdit = async (vertices: { x: number; y: number }[]) => {
    if (!shapeEditRoomId) return
    const room = rooms?.find((r) => r.id === shapeEditRoomId)
    if (!room) return
    if (polygonSelfIntersects(vertices)) return
    const round2 = (n: number) => Math.round(n * 100) / 100
    const roundedVertices = vertices.map((v) => ({ x: round2(v.x), y: round2(v.y) }))
    const { minX, maxX, minY, maxY } = vertexBoundingBox(roundedVertices)
    const centerShiftX = (minX + maxX) / 2
    const centerShiftY = (minY + maxY) / 2
    const recentered = roundedVertices.map((v) => ({ x: round2(v.x - centerShiftX), y: round2(v.y - centerShiftY) }))

    const defaultRect = roomVertices({ ...room, vertices: null })
    const isStillDefaultRect =
      recentered.length === defaultRect.length &&
      recentered.every((v, i) => Math.abs(v.x - defaultRect[i].x) < 0.001 && Math.abs(v.y - defaultRect[i].y) < 0.001)

    const roomIndex = rooms?.findIndex((r) => r.id === room.id) ?? 0
    const oldPos = room.x !== null && room.y !== null ? { x: room.x, y: room.y } : defaultRoomPosition(roomIndex)
    let newX = oldPos.x
    let newY = oldPos.y
    if (canvasSize && positionBasis && (centerShiftX !== 0 || centerShiftY !== 0)) {
      const oldCenterRawX = fractionToRawPixel(oldPos.x, canvasSize.width, positionBasis.width)
      const oldCenterRawY = fractionToRawPixel(oldPos.y, canvasSize.height, positionBasis.height)
      newX = rawPixelToFraction(oldCenterRawX + centerShiftX * BASE_PX_PER_METER, canvasSize.width, positionBasis.width)
      newY = rawPixelToFraction(oldCenterRawY + centerShiftY * BASE_PX_PER_METER, canvasSize.height, positionBasis.height)
    }

    setSaving(true)
    try {
      const updated = await updateRoomShape(room.id, {
        vertices: isStillDefaultRect ? null : recentered,
        lengthM: round2(maxX - minX),
        widthM: round2(maxY - minY),
        x: newX,
        y: newY,
      })
      setRooms((prev) => (prev ?? []).map((r) => (r.id === updated.id ? updated : r)))
      setShapeEditVertices(recentered)
      if (selectedId === updated.id) {
        setEditLength(String(updated.lengthM))
        setEditWidth(String(updated.widthM))
      }
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save room shape.')
    } finally {
      setSaving(false)
    }
  }

  const handleAddShapeVertex = (afterIndex: number) => {
    if (!shapeEditVertices) return
    const a = shapeEditVertices[afterIndex]
    const b = shapeEditVertices[(afterIndex + 1) % shapeEditVertices.length]
    const next = [...shapeEditVertices]
    next.splice(afterIndex + 1, 0, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
    setShapeEditVertices(next)
    void commitShapeEdit(next)
  }

  const handleDeleteShapeVertex = (index: number) => {
    if (!shapeEditVertices || shapeEditVertices.length <= 3) return
    const next = shapeEditVertices.filter((_, i) => i !== index)
    setShapeEditVertices(next)
    void commitShapeEdit(next)
  }

  const handleVertexPointerDown = (index: number, e: PointerEvent<HTMLSpanElement>) => {
    if (e.button !== 0) return
    e.stopPropagation()
    const vertex = shapeEditVertices?.[index]
    shapeVertexDragRef.current = { pointerId: e.pointerId, index, startX: vertex?.x ?? 0, startY: vertex?.y ?? 0 }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handleVertexPointerMove = (e: PointerEvent<HTMLSpanElement>) => {
    const drag = shapeVertexDragRef.current
    if (!drag || drag.pointerId !== e.pointerId || !shapeEditRoomRef.current || !shapeEditVertices) return
    e.stopPropagation()
    suppressRoomClickRef.current = true
    const box = vertexBoundingBox(shapeEditVertices)
    const rect = shapeEditRoomRef.current.getBoundingClientRect()
    let localX = box.minX + ((e.clientX - rect.left) / rect.width) * (box.maxX - box.minX)
    let localY = box.minY + ((e.clientY - rect.top) / rect.height) * (box.maxY - box.minY)
    if (e.shiftKey) {
      const dx = localX - drag.startX
      const dy = localY - drag.startY
      const snappedAngle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4)
      const distance = Math.hypot(dx, dy)
      localX = drag.startX + distance * Math.cos(snappedAngle)
      localY = drag.startY + distance * Math.sin(snappedAngle)
    } else if (!e.altKey && canvasSize && positionBasis && rooms && shapeEditRoomId) {
      const editingIndex = rooms.findIndex((r) => r.id === shapeEditRoomId)
      const editingRoom = rooms[editingIndex]
      if (editingRoom) {
        const editingPos =
          editingRoom.x !== null && editingRoom.y !== null
            ? { x: editingRoom.x, y: editingRoom.y }
            : defaultRoomPosition(editingIndex)
        const centerRawX = fractionToRawPixel(editingPos.x, canvasSize.width, positionBasis.width)
        const centerRawY = fractionToRawPixel(editingPos.y, canvasSize.height, positionBasis.height)
        const candidateWorldX = centerRawX + localX * BASE_PX_PER_METER
        const candidateWorldY = centerRawY + localY * BASE_PX_PER_METER

        const candidates = collectSnapCandidates(
          rooms,
          shapeEditRoomId,
          shapeEditVertices,
          [drag.index],
          centerRawX,
          centerRawY,
          canvasSize,
          positionBasis,
        )

        const thresholdRawPx = SNAP_THRESHOLD_PX / zoom
        let bestDx = thresholdRawPx
        let bestDy = thresholdRawPx
        let snappedWorldX: number | null = null
        let snappedWorldY: number | null = null
        candidates.forEach((p) => {
          const dx = Math.abs(p.x - candidateWorldX)
          if (dx < bestDx) {
            bestDx = dx
            snappedWorldX = p.x
          }
          const dy = Math.abs(p.y - candidateWorldY)
          if (dy < bestDy) {
            bestDy = dy
            snappedWorldY = p.y
          }
        })
        localX = ((snappedWorldX ?? candidateWorldX) - centerRawX) / BASE_PX_PER_METER
        localY = ((snappedWorldY ?? candidateWorldY) - centerRawY) / BASE_PX_PER_METER
      }
    }
    localX = Math.round(localX * 100) / 100
    localY = Math.round(localY * 100) / 100
    setShapeEditVertices((prev) => {
      if (!prev) return prev
      const next = [...prev]
      next[drag.index] = { x: localX, y: localY }
      return next
    })
  }

  const handleVertexPointerFinish = (e: PointerEvent<HTMLSpanElement>) => {
    const drag = shapeVertexDragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    e.stopPropagation()
    shapeVertexDragRef.current = null
    setTimeout(() => {
      suppressRoomClickRef.current = false
    }, 0)
    if (shapeEditVertices) void commitShapeEdit(shapeEditVertices)
  }

  const handleWallPointerDown = (aIndex: number, bIndex: number, e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.stopPropagation()
    const a = shapeEditVertices?.[aIndex]
    const b = shapeEditVertices?.[bIndex]
    if (!a || !b) return
    shapeWallDragRef.current = { pointerId: e.pointerId, aIndex, bIndex, startAX: a.x, startAY: a.y, startBX: b.x, startBY: b.y }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handleWallPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const drag = shapeWallDragRef.current
    if (!drag || drag.pointerId !== e.pointerId || !shapeEditRoomRef.current || !shapeEditVertices) return
    e.stopPropagation()
    suppressRoomClickRef.current = true
    const box = vertexBoundingBox(shapeEditVertices)
    const rect = shapeEditRoomRef.current.getBoundingClientRect()
    const pointerX = box.minX + ((e.clientX - rect.left) / rect.width) * (box.maxX - box.minX)
    const pointerY = box.minY + ((e.clientY - rect.top) / rect.height) * (box.maxY - box.minY)

    const edgeX = drag.startBX - drag.startAX
    const edgeY = drag.startBY - drag.startAY
    const edgeLen = Math.hypot(edgeX, edgeY) || 1
    const nx = -edgeY / edgeLen
    const ny = edgeX / edgeLen
    const t = (pointerX - drag.startAX) * nx + (pointerY - drag.startAY) * ny

    let newAX = drag.startAX + t * nx
    let newAY = drag.startAY + t * ny
    let newBX = drag.startBX + t * nx
    let newBY = drag.startBY + t * ny

    const isVertical = Math.abs(edgeX) < 0.001
    const isHorizontal = Math.abs(edgeY) < 0.001
    if ((isVertical || isHorizontal) && !e.altKey && canvasSize && positionBasis && rooms && shapeEditRoomId) {
      const editingIndex = rooms.findIndex((r) => r.id === shapeEditRoomId)
      const editingRoom = rooms[editingIndex]
      if (editingRoom) {
        const editingPos =
          editingRoom.x !== null && editingRoom.y !== null
            ? { x: editingRoom.x, y: editingRoom.y }
            : defaultRoomPosition(editingIndex)
        const centerRawX = fractionToRawPixel(editingPos.x, canvasSize.width, positionBasis.width)
        const centerRawY = fractionToRawPixel(editingPos.y, canvasSize.height, positionBasis.height)
        const candidates = collectSnapCandidates(
          rooms,
          shapeEditRoomId,
          shapeEditVertices,
          [drag.aIndex, drag.bIndex],
          centerRawX,
          centerRawY,
          canvasSize,
          positionBasis,
        )
        const thresholdRawPx = SNAP_THRESHOLD_PX / zoom
        if (isVertical) {
          const candidateWorldX = centerRawX + newAX * BASE_PX_PER_METER
          let bestDx = thresholdRawPx
          let snappedWorldX: number | null = null
          candidates.forEach((p) => {
            const dx = Math.abs(p.x - candidateWorldX)
            if (dx < bestDx) {
              bestDx = dx
              snappedWorldX = p.x
            }
          })
          if (snappedWorldX !== null) {
            newAX = (snappedWorldX - centerRawX) / BASE_PX_PER_METER
            newBX = newAX
          }
        } else {
          const candidateWorldY = centerRawY + newAY * BASE_PX_PER_METER
          let bestDy = thresholdRawPx
          let snappedWorldY: number | null = null
          candidates.forEach((p) => {
            const dy = Math.abs(p.y - candidateWorldY)
            if (dy < bestDy) {
              bestDy = dy
              snappedWorldY = p.y
            }
          })
          if (snappedWorldY !== null) {
            newAY = (snappedWorldY - centerRawY) / BASE_PX_PER_METER
            newBY = newAY
          }
        }
      }
    }

    newAX = Math.round(newAX * 100) / 100
    newAY = Math.round(newAY * 100) / 100
    newBX = Math.round(newBX * 100) / 100
    newBY = Math.round(newBY * 100) / 100
    setShapeEditVertices((prev) => {
      if (!prev) return prev
      const next = [...prev]
      next[drag.aIndex] = { x: newAX, y: newAY }
      next[drag.bIndex] = { x: newBX, y: newBY }
      return next
    })
  }

  const handleWallPointerFinish = (e: PointerEvent<HTMLDivElement>) => {
    const drag = shapeWallDragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    e.stopPropagation()
    shapeWallDragRef.current = null
    setTimeout(() => {
      suppressRoomClickRef.current = false
    }, 0)
    if (shapeEditVertices) void commitShapeEdit(shapeEditVertices)
  }

  return {
    shapeEditRoomId,
    setShapeEditRoomId,
    shapeEditVertices,
    setShapeEditVertices,
    shapeEditRoomRef,
    shapeEditOverlapRoomIds,
    handleEnterShapeEdit,
    handleAddShapeVertex,
    handleDeleteShapeVertex,
    handleVertexPointerDown,
    handleVertexPointerMove,
    handleVertexPointerFinish,
    handleWallPointerDown,
    handleWallPointerMove,
    handleWallPointerFinish,
  }
}
