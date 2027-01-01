import { useState, type PointerEvent, type ReactNode } from 'react'
import { DEFAULT_CT_MAX, DEFAULT_CT_MIN, WHEEL_RADIUS, ctGradientCss, fromWheelPoint, toWheelPoint } from '../lib/colorWheel'
import { hueSatToRgb, mirekToRgb, rgbToCss, rgbToHueSat } from '../lib/sceneColor'

export interface RgbColor {
  r: number
  g: number
  b: number
}

interface ColorModePickerProps {
  color: RgbColor
  onChange: (color: RgbColor) => void
  ctRange?: { min: number; max: number }
  trailingTabContent?: ReactNode
  onCommit?: (color: RgbColor) => void
}

function rgbTupleToObject([r, g, b]: [number, number, number]): RgbColor {
  return { r, g, b }
}

export function ColorModePicker({ color, onChange, ctRange, trailingTabContent, onCommit }: ColorModePickerProps) {
  const [mode, setMode] = useState<'color' | 'white'>('color')
  const [ct, setCt] = useState(Math.round((DEFAULT_CT_MIN + DEFAULT_CT_MAX) / 2))
  const [dragging, setDragging] = useState(false)
  const ctMin = ctRange?.min ?? DEFAULT_CT_MIN
  const ctMax = ctRange?.max ?? DEFAULT_CT_MAX

  const { hue, sat } = rgbToHueSat(color.r, color.g, color.b)

  const wheelPointFromEvent = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    return fromWheelPoint(e.clientX - rect.left - WHEEL_RADIUS, e.clientY - rect.top - WHEEL_RADIUS)
  }

  const handleWheelDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    setDragging(true)
    const next = wheelPointFromEvent(e)
    onChange(rgbTupleToObject(hueSatToRgb(next.hue, next.sat)))
  }

  const handleWheelMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return
    const next = wheelPointFromEvent(e)
    onChange(rgbTupleToObject(hueSatToRgb(next.hue, next.sat)))
  }

  const handleWheelUp = () => {
    setDragging(false)
    onCommit?.(color)
  }

  const ctFromEvent = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    if (rect.width === 0) return null
    const t = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
    return Math.round(ctMax - t * (ctMax - ctMin))
  }

  const handleCtDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    setDragging(true)
    const next = ctFromEvent(e)
    if (next === null) return
    setCt(next)
    onChange(rgbTupleToObject(mirekToRgb(next)))
  }

  const handleCtMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return
    const next = ctFromEvent(e)
    if (next === null) return
    setCt(next)
    onChange(rgbTupleToObject(mirekToRgb(next)))
  }

  const handleCtUp = () => {
    setDragging(false)
    onCommit?.(color)
  }

  const handleModeChange = (next: 'color' | 'white') => {
    if (next === mode) return
    setMode(next)
    if (next === 'white') onChange(rgbTupleToObject(mirekToRgb(ct)))
  }

  const wheelCursor = toWheelPoint(hue, sat)
  const ctCursorPct = ((ctMax - ct) / (ctMax - ctMin)) * 100
  const colorTuple: [number, number, number] = [color.r, color.g, color.b]
  const previewColor = mode === 'color' ? rgbToCss(colorTuple) : rgbToCss(mirekToRgb(ct))

  return (
    <div className="color-mode-picker">
      <div className="color-mode-tabs">
        <button
          type="button"
          className={mode === 'color' ? 'active' : undefined}
          data-help-key="color-mode-picker-tabs"
          onClick={() => handleModeChange('color')}
        >
          Color
        </button>
        <button
          type="button"
          className={mode === 'white' ? 'active' : undefined}
          data-help-key="color-mode-picker-tabs"
          onClick={() => handleModeChange('white')}
        >
          White
        </button>
        {trailingTabContent}
      </div>

      <div className="color-picker-body">
        {mode === 'color' ? (
          <div
            className="color-wheel"
            data-help-key="color-mode-picker-wheel"
            onPointerDown={handleWheelDown}
            onPointerMove={handleWheelMove}
            onPointerUp={handleWheelUp}
          >
            <span className="color-wheel-cursor" style={{ left: wheelCursor.x, top: wheelCursor.y, background: rgbToCss(colorTuple) }} aria-hidden="true" />
          </div>
        ) : (
          <div
            className="ct-track"
            data-help-key="color-mode-picker-wheel"
            style={{ background: ctGradientCss(ctMin, ctMax) }}
            onPointerDown={handleCtDown}
            onPointerMove={handleCtMove}
            onPointerUp={handleCtUp}
          >
            <span className="ct-track-cursor" style={{ left: `${ctCursorPct}%`, background: rgbToCss(mirekToRgb(ct)) }} aria-hidden="true" />
          </div>
        )}
        <span className="color-preview-swatch" data-help-key="color-mode-picker-preview" style={{ background: previewColor }} aria-hidden="true" />
      </div>
    </div>
  )
}
