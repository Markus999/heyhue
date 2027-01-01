import { useEffect, useState } from 'react'
import { listDevicePositions } from '../api/hueDevicePositions'

export function useOverviewDevicePositions(setError: (message: string | null) => void) {
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>({})
  const [heights, setHeights] = useState<Record<string, number>>({})

  useEffect(() => {
    listDevicePositions()
      .then((list) => {
        setPositions(Object.fromEntries(list.map((p) => [p.deviceId, { x: p.x, y: p.y }])))
        setHeights(Object.fromEntries(list.filter((p) => p.z !== null && p.z !== undefined).map((p) => [p.deviceId, p.z as number])))
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load device positions.'))
  }, [setError])

  return { positions, setPositions, heights, setHeights }
}
