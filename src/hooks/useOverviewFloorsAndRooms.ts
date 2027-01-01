import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react'
import { createFloor, listFloors, type Floor } from '../api/hueFloors'
import { listRooms, type Room } from '../api/hueRooms'
import { loadOverviewViewFloor, saveOverviewViewFloor } from '../lib/storage'

export function useOverviewFloorsAndRooms(
  currentBridgeId: string | null | undefined,
  setError: (message: string | null) => void,
  setSelectedId: Dispatch<SetStateAction<string | null>>,
  hasUserAdjustedViewRef: React.MutableRefObject<boolean>,
) {
  const [rooms, setRooms] = useState<Room[] | null>(null)
  const [floors, setFloors] = useState<Floor[] | null>(null)
  const [currentFloorId, setCurrentFloorId] = useState<string | null>(null)

  const currentFloorNumber = useMemo(
    () => (currentFloorId === null ? 0 : (floors ?? []).find((f) => f.id === currentFloorId)?.floorNumber ?? 0),
    [currentFloorId, floors],
  )

  const refetch = () => {
    if (currentBridgeId === undefined) return
    listRooms(currentBridgeId, currentFloorId)
      .then((r) => {
        setRooms(r)
        setError(null)
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load rooms.'))
  }

  useEffect(refetch, [currentBridgeId, currentFloorId, setError])

  useEffect(() => {
    if (!currentBridgeId) {
      // oxlint-disable-next-line react/set-state-in-effect -- resetting when there's no resolved bridge is intentional here
      setFloors([])
      setCurrentFloorId(null)
      return
    }
    listFloors(currentBridgeId)
      .then((fetchedFloors) => {
        setFloors(fetchedFloors)
        const stored = loadOverviewViewFloor(currentBridgeId)
        const stillExists = stored === null || fetchedFloors.some((f) => f.id === stored)
        // oxlint-disable-next-line react/set-state-in-effect -- reacting to currentBridgeId resolving, not a value derived every render
        setCurrentFloorId(stillExists ? stored : null)
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load floors.'))
  }, [currentBridgeId, setError])

  const floorNumbers = useMemo(
    () => Array.from(new Set([0, ...(floors ?? []).map((f) => f.floorNumber)])).sort((a, b) => b - a),
    [floors],
  )

  const handleSwitchFloor = (floorId: string | null) => {
    if (floorId === currentFloorId) return
    hasUserAdjustedViewRef.current = true
    setCurrentFloorId(floorId)
    setSelectedId(null)
    if (currentBridgeId) saveOverviewViewFloor(currentBridgeId, floorId)
  }

  const handleAddFloor = async (direction: 'above' | 'below') => {
    if (!currentBridgeId) return
    try {
      const floor = await createFloor(currentBridgeId, direction)
      setFloors(await listFloors(currentBridgeId))
      handleSwitchFloor(floor.id)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add floor.')
    }
  }

  return {
    rooms,
    setRooms,
    floors,
    setFloors,
    currentFloorId,
    currentFloorNumber,
    floorNumbers,
    handleSwitchFloor,
    handleAddFloor,
  }
}
