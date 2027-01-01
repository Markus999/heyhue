import { useEffect, useRef, useState } from 'react'
import type { Room } from '../api/hueRooms'
import type { RoomDevice } from '../lib/overviewTypes'

export function useDeviceHoverToolbox(view3D: boolean, zoom: number, pan: { x: number; y: number }, isoSpinDeg: number, isoTiltDeg: number) {
  const [hoverToolbox, setHoverToolbox] = useState<{
    device: RoomDevice
    room: Room
    left: number
    top: number
  } | null>(null)
  const hoverToolboxCloseTimerRef = useRef<number | null>(null)
  const cancelHoverToolboxClose = () => {
    if (hoverToolboxCloseTimerRef.current !== null) {
      window.clearTimeout(hoverToolboxCloseTimerRef.current)
      hoverToolboxCloseTimerRef.current = null
    }
  }
  const scheduleHoverToolboxClose = (deviceId: string) => {
    cancelHoverToolboxClose()
    hoverToolboxCloseTimerRef.current = window.setTimeout(() => {
      setHoverToolbox((current) => (current?.device.id === deviceId ? null : current))
    }, 150)
  }

  useEffect(() => {
    setHoverToolbox(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view3D, zoom, pan.x, pan.y, isoSpinDeg, isoTiltDeg])

  return { hoverToolbox, setHoverToolbox, cancelHoverToolboxClose, scheduleHoverToolboxClose }
}
