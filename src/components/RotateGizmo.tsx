import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { ISO_TILT_MAX_DEG, ISO_TILT_MIN_DEG } from '../lib/overviewCoords'

const GIZMO_KNOB_EDGE_MARGIN_PX = 8

const ISO_ORBIT_DEG_PER_PX = 0.5

interface RotateGizmoProps {
  stageRotated: boolean
  targetDiameterPx: number
  isoSpinDeg: number
  isoTiltDeg: number
  onSpinChange: (deg: number) => void
  onTiltChange: (deg: number) => void
}

export function RotateGizmo({ stageRotated, targetDiameterPx, isoSpinDeg, isoTiltDeg, onSpinChange, onTiltChange }: RotateGizmoProps) {
  const rotateGizmoRef = useRef<HTMLDivElement>(null)
  const rotateGizmoDragRef = useRef<{
    pointerId: number
    startClientX: number
    startClientY: number
    startSpinDeg: number
    startTiltDeg: number
  } | null>(null)
  const [gizmoDiameter, setGizmoDiameter] = useState(60)

  useEffect(() => {
    if (!stageRotated) return
    const el = rotateGizmoRef.current
    if (!el) return
    const observer = new ResizeObserver(() => {
      setGizmoDiameter(el.clientWidth)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [stageRotated])

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    rotateGizmoDragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startSpinDeg: isoSpinDeg,
      startTiltDeg: isoTiltDeg,
    }
  }

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const drag = rotateGizmoDragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    onSpinChange(drag.startSpinDeg + (e.clientX - drag.startClientX) * ISO_ORBIT_DEG_PER_PX)
    onTiltChange(drag.startTiltDeg - (e.clientY - drag.startClientY) * ISO_ORBIT_DEG_PER_PX)
  }

  const handlePointerFinish = (e: PointerEvent<HTMLDivElement>) => {
    if (rotateGizmoDragRef.current?.pointerId !== e.pointerId) return
    rotateGizmoDragRef.current = null
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      onSpinChange(isoSpinDeg - 15)
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      onSpinChange(isoSpinDeg + 15)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      onTiltChange(isoTiltDeg + 5)
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      onTiltChange(isoTiltDeg - 5)
    }
  }

  if (!stageRotated) return null

  const gizmoKnobTravelPx = gizmoDiameter / 2 - GIZMO_KNOB_EDGE_MARGIN_PX
  const gizmoTiltFraction = (isoTiltDeg - ISO_TILT_MIN_DEG) / (ISO_TILT_MAX_DEG - ISO_TILT_MIN_DEG)
  const gizmoKnobY = gizmoKnobTravelPx * (1 - 2 * gizmoTiltFraction)
  const isoSpinDisplayDeg = Math.round(((isoSpinDeg % 360) + 360) % 360)

  return (
    <div
      ref={rotateGizmoRef}
      className="layout-rotate-gizmo"
      style={{ width: targetDiameterPx, height: targetDiameterPx }}
      role="slider"
      tabIndex={0}
      aria-label={`Rotate and tilt 3D view -- heading ${isoSpinDisplayDeg}°, tilt ${Math.round(isoTiltDeg)}°`}
      aria-valuemin={0}
      aria-valuemax={360}
      aria-valuenow={isoSpinDisplayDeg}
      title={`Heading ${isoSpinDisplayDeg}°, tilt ${Math.round(isoTiltDeg)}°`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerFinish}
      onPointerCancel={handlePointerFinish}
      onKeyDown={handleKeyDown}
    >
      <div className="layout-rotate-gizmo-tilt-track" aria-hidden="true" />
      <div className="layout-rotate-gizmo-ball" aria-hidden="true" style={{ transform: `translateY(${gizmoKnobY}px)` }} />
      <svg className="layout-rotate-gizmo-arrows" aria-hidden="true" viewBox="0 0 32 32" style={{ transform: `rotate(${isoSpinDeg}deg)` }}>
        <path d="M 16 4 A 12 12 0 0 1 27.3 12.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <polygon points="27.3,7.2 27.3,12.5 22.4,10.4" fill="currentColor" />
        <path d="M 16 28 A 12 12 0 0 1 4.7 19.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <polygon points="4.7,24.8 4.7,19.5 9.6,21.6" fill="currentColor" />
      </svg>
    </div>
  )
}
