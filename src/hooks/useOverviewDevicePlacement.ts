import { useRef, useState, type Dispatch, type DragEvent, type SetStateAction } from 'react'
import type { Device } from '../api/hueBridge'
import type { Room } from '../api/hueRooms'
import { deleteDevicePosition, setDevicePosition } from '../api/hueDevicePositions'
import { moveDeviceToRoom, type BridgeSource } from '../lib/bridgeSource'
import { syncEntertainmentPositionsForDevice } from '../lib/entertainmentPlacement'
import type { BridgeRoom } from '../lib/overviewTypes'

export function useOverviewDevicePlacement(
  source: BridgeSource,
  devices: Device[] | null,
  bridgeRooms: BridgeRoom[] | null,
  selected: Room | null,
  positions: Record<string, { x: number; y: number }>,
  setPositions: Dispatch<SetStateAction<Record<string, { x: number; y: number }>>>,
  refetchBridgeRooms: () => Promise<void>,
  setError: (message: string | null) => void,
) {
  const [dragging, setDragging] = useState<{ deviceId: string; fromBridgeRoomId: string } | null>(null)
  const [dragOverRoomId, setDragOverRoomId] = useState<string | null>(null)
  const [movingDeviceId, setMovingDeviceId] = useState<string | null>(null)
  const dragGhostRefs = useRef<Record<string, HTMLSpanElement | null>>({})
  const canvasDragGhostRef = useRef<HTMLSpanElement>(null)

  const handleDrop = async (room: Room, e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    if (!dragging) return
    const { deviceId, fromBridgeRoomId } = dragging
    setDragging(null)
    setDragOverRoomId(null)

    if (!room.bridgeRoomId) {
      setError('Devices can only be dragged onto a room that also exists on the bridge.')
      return
    }

    const crossRoom = fromBridgeRoomId !== room.bridgeRoomId
    if (crossRoom) {
      const deviceName = devices?.find((d) => d.id === deviceId)?.metadata?.name ?? deviceId
      if (!window.confirm(`Move "${deviceName}" to "${room.name}"?`)) return
    }

    const rect = e.currentTarget.getBoundingClientRect()
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height))
    const previousPos = positions[deviceId]
    setPositions((prev) => ({ ...prev, [deviceId]: { x, y } }))
    void setDevicePosition(deviceId, x, y)
    void syncEntertainmentPositionsForDevice(source, deviceId, x, y)

    if (!crossRoom) return

    const fromRoom = bridgeRooms?.find((r) => r.id === fromBridgeRoomId)
    const toRoom = bridgeRooms?.find((r) => r.id === room.bridgeRoomId)
    if (!fromRoom || !toRoom) return

    setMovingDeviceId(deviceId)
    try {
      await moveDeviceToRoom(source, deviceId, fromRoom, toRoom)
      await refetchBridgeRooms()
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to move the device to the new room.')
      setPositions((prev) => {
        const next = { ...prev }
        if (previousPos) next[deviceId] = previousPos
        else delete next[deviceId]
        return next
      })
    } finally {
      setMovingDeviceId(null)
    }
  }

  const handlePickDeviceRoom = async (deviceId: string, toRoomId: string) => {
    const fromRoom = selected?.bridgeRoomId ? bridgeRooms?.find((r) => r.id === selected.bridgeRoomId) : undefined
    const toRoom = bridgeRooms?.find((r) => r.id === toRoomId)
    if (!fromRoom || !toRoom || fromRoom.id === toRoom.id) return
    const deviceName = devices?.find((d) => d.id === deviceId)?.metadata?.name ?? deviceId
    if (!window.confirm(`Move "${deviceName}" to "${toRoom.metadata?.name ?? toRoom.id}"?`)) return
    const previousPos = positions[deviceId]
    setPositions((prev) => ({ ...prev, [deviceId]: { x: 0.5, y: 0.5 } }))
    void setDevicePosition(deviceId, 0.5, 0.5)
    void syncEntertainmentPositionsForDevice(source, deviceId, 0.5, 0.5)
    setMovingDeviceId(deviceId)
    try {
      await moveDeviceToRoom(source, deviceId, fromRoom, toRoom)
      await refetchBridgeRooms()
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to move the device to the new room.')
      setPositions((prev) => {
        const next = { ...prev }
        if (previousPos) next[deviceId] = previousPos
        else delete next[deviceId]
        return next
      })
    } finally {
      setMovingDeviceId(null)
    }
  }

  const handleUnpositionDevice = async (deviceId: string) => {
    await deleteDevicePosition(deviceId)
    setPositions((prev) => {
      const next = { ...prev }
      delete next[deviceId]
      return next
    })
  }

  return {
    dragging,
    setDragging,
    dragOverRoomId,
    setDragOverRoomId,
    movingDeviceId,
    setMovingDeviceId,
    dragGhostRefs,
    canvasDragGhostRef,
    handleDrop,
    handlePickDeviceRoom,
    handleUnpositionDevice,
  }
}
