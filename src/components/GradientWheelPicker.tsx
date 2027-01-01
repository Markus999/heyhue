import { useRef, useState, type PointerEvent } from 'react'
import { WHEEL_RADIUS as RADIUS, fromWheelPoint, toWheelPoint } from '../lib/colorWheel'
import { rgbToCss, rgbToHueSat, hueSatToRgb } from '../lib/sceneColor'
import type { RgbColor } from '../lib/sceneEffects'

const FAN_OUT_RADIUS = 22
const FAN_OUT_OPTION_RADIUS = 46

interface GradientWheelPickerProps {
  colors: RgbColor[]
  minColors: number
  maxColors: number
  onChange: (colors: RgbColor[], removedIndex?: number) => void
}

export function GradientWheelPicker({ colors, minColors, maxColors, onChange }: GradientWheelPickerProps) {
  const wheelRef = useRef<HTMLDivElement>(null)
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null)
  const [fanOut, setFanOut] = useState<{ x: number; y: number; indices: number[] } | null>(null)

  const openFan = fanOut?.indices.every((i) => i < colors.length) ? fanOut : null
  const points = colors.map((c) => rgbToHueSat(c.r, c.g, c.b))

  const nearestPointIndex = (hueVal: number, satVal: number) => {
    const target = toWheelPoint(hueVal, satVal)
    let bestIndex = 0
    let bestDist = Infinity
    points.forEach((p, i) => {
      const pt = toWheelPoint(p.hue, p.sat)
      const dist = Math.hypot(pt.x - target.x, pt.y - target.y)
      if (dist < bestDist) {
        bestDist = dist
        bestIndex = i
      }
    })
    return bestIndex
  }

  const overlappingIndices = (x: number, y: number) =>
    points
      .map((p, i) => ({ i, pt: toWheelPoint(p.hue, p.sat) }))
      .filter(({ pt }) => Math.hypot(pt.x - x, pt.y - y) <= FAN_OUT_RADIUS)
      .map(({ i }) => i)

  const setColorAt = (index: number, hueVal: number, satVal: number) => {
    const [r, g, b] = hueSatToRgb(hueVal, satVal)
    onChange(colors.map((c, i) => (i === index ? { r, g, b } : c)))
  }

  const handleWheelDown = (e: PointerEvent<HTMLDivElement>) => {
    const rect = wheelRef.current?.getBoundingClientRect()
    if (!rect) return
    setFanOut(null)
    const x = e.clientX - rect.left
    const y = e.clientY - rect.top

    const overlapping = overlappingIndices(x, y)
    if (overlapping.length > 1) {
      setFanOut({ x, y, indices: overlapping })
      return
    }

    e.currentTarget.setPointerCapture(e.pointerId)
    const point = fromWheelPoint(x - RADIUS, y - RADIUS)
    const index = overlapping[0] ?? nearestPointIndex(point.hue, point.sat)
    setDraggingIndex(index)
    setColorAt(index, point.hue, point.sat)
  }

  const handleWheelMove = (e: PointerEvent<HTMLDivElement>) => {
    if (draggingIndex === null) return
    const rect = wheelRef.current?.getBoundingClientRect()
    if (!rect) return
    const point = fromWheelPoint(e.clientX - rect.left - RADIUS, e.clientY - rect.top - RADIUS)
    setColorAt(draggingIndex, point.hue, point.sat)
  }

  const handleWheelUp = () => setDraggingIndex(null)

  const pickFromFanOut = (index: number, x: number, y: number) => {
    const point = fromWheelPoint(x - RADIUS, y - RADIUS)
    setFanOut(null)
    setDraggingIndex(index)
    setColorAt(index, point.hue, point.sat)
  }

  const addColor = () => {
    if (colors.length >= maxColors) return
    const last = colors[colors.length - 1] ?? { r: 255, g: 255, b: 255 }
    setFanOut(null)
    onChange([...colors, last])
  }

  const removeColor = (index: number) => {
    if (colors.length <= minColors) return
    setFanOut(null)
    onChange(
      colors.filter((_, i) => i !== index),
      index,
    )
  }

  return (
    <>
      <div ref={wheelRef} className="color-wheel" onPointerDown={handleWheelDown} onPointerMove={handleWheelMove} onPointerUp={handleWheelUp}>
        {points.map((p, i) => {
          if (openFan?.indices.includes(i)) return null
          const pos = toWheelPoint(p.hue, p.sat)
          const c = colors[i]
          return (
            <span
              key={i}
              className={`color-wheel-pin${draggingIndex === i ? ' dragging' : ''}`}
              style={{ left: pos.x, top: pos.y, background: rgbToCss([c.r, c.g, c.b]) }}
            >
              <span className="color-wheel-pin-label">{i + 1}</span>
            </span>
          )
        })}

        {openFan && (
          <>
            {openFan.indices.map((pointIndex, orderInFan) => {
              const angle = (orderInFan / openFan.indices.length) * 2 * Math.PI - Math.PI / 2
              const optX = openFan.x + FAN_OUT_OPTION_RADIUS * Math.cos(angle)
              const optY = openFan.y + FAN_OUT_OPTION_RADIUS * Math.sin(angle)
              const c = colors[pointIndex]
              return (
                <button
                  type="button"
                  key={pointIndex}
                  className="color-wheel-pin color-wheel-fanout-option"
                  style={{ left: optX, top: optY, background: rgbToCss([c.r, c.g, c.b]) }}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation()
                    pickFromFanOut(pointIndex, optX, optY)
                  }}
                >
                  <span className="color-wheel-pin-label">{pointIndex + 1}</span>
                </button>
              )
            })}
          </>
        )}
      </div>
      <div className="gradient-color-row">
        {colors.map((c, i) => (
          <button
            key={i}
            type="button"
            className="gradient-color-swatch"
            style={{ background: rgbToCss([c.r, c.g, c.b]) }}
            onClick={() => removeColor(i)}
            disabled={colors.length <= minColors}
            aria-label={`Remove color ${i + 1}`}
          >
            −
          </button>
        ))}
        {colors.length < maxColors && (
          <button type="button" className="gradient-color-add" onClick={addColor} aria-label="Add color">
            +
          </button>
        )}
      </div>
    </>
  )
}
