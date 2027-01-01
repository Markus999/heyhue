import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import { DEFAULT_CT_MAX, DEFAULT_CT_MIN, WHEEL_RADIUS as RADIUS, ctGradientCss, fromWheelPoint, toWheelPoint } from '../lib/colorWheel'
import { hueSatToRgb, mirekToRgb, rgbToCss, rgbToHueSat, rgbToXy, xyToRgb } from '../lib/sceneColor'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'
import type { GradientInfo, GradientPoint } from '../hooks/useLightExtras'
import { compensateRandomPixelatedOrder, GRADIENT_STYLES, styleForApiMode, type GradientStyle } from '../lib/gradientStyles'
import { LightConfigFields } from './LightConfigFields'

interface LightEditDialogProps {
  open: boolean
  initialHue: number
  initialSat: number
  initialCt: number
  initialBri: number
  initialColorMode?: string
  ctRange?: { min: number; max: number }
  gradient?: GradientInfo
  onClose: () => void
  onPickColor: (hue: number, sat: number) => Promise<void>
  onPickColorTemp: (mirek: number) => Promise<void>
  onPickBrightness: (bri: number) => Promise<void>
  onPickGradient: (points: GradientPoint[], mode: string) => Promise<void>
  lightConfig?: {
    initialFunction?: string
    initialPowerupPreset?: string
    onPickFunction: (fn: string) => Promise<void>
    onPickPowerup: (powerup: Record<string, unknown>) => Promise<void>
  }
  onUnposition?: () => Promise<void>
  room?: {
    currentRoomId: string
    rooms: { id: string; name: string }[]
    onPickRoom: (roomId: string) => Promise<void>
  }
  name?: {
    value: string
    onRename: (name: string) => Promise<void>
  }
}

const FAN_OUT_RADIUS = 22
const FAN_OUT_OPTION_RADIUS = 46

function looksLikeActiveGradient(gradient: GradientInfo | undefined): boolean {
  if (!gradient || gradient.points.length < 2) return false
  const [first, ...rest] = gradient.points
  return rest.some((p) => p.color.xy.x !== first.color.xy.x || p.color.xy.y !== first.color.xy.y)
}

function gradientSignature(gradient: GradientInfo | undefined): string {
  if (!gradient) return ''
  return `${gradient.mode}:${gradient.points.map((p) => `${p.color.xy.x},${p.color.xy.y}`).join('|')}`
}

function defaultMode(
  initialColorMode: string | undefined,
  gradient: GradientInfo | undefined,
): 'color' | 'white' | 'gradient' {
  if (initialColorMode === 'ct') return 'white'
  if (looksLikeActiveGradient(gradient)) return 'gradient'
  return 'color'
}

function gradientPreviewCss(points: { hue: number; sat: number }[], reversed: boolean, smooth: boolean): string {
  if (points.length === 0) return 'transparent'
  const ordered = reversed ? [...points].reverse() : points
  const colors = ordered.map((p) => rgbToCss(hueSatToRgb(p.hue, p.sat)))
  if (colors.length === 1) return colors[0]
  if (smooth) return `linear-gradient(to right, ${colors.join(', ')})`
  const stops = colors.flatMap((color, i) => [
    `${color} ${(i / colors.length) * 100}%`,
    `${color} ${((i + 1) / colors.length) * 100}%`,
  ])
  return `linear-gradient(to right, ${stops.join(', ')})`
}

function pointToHueSat(point: GradientPoint): { hue: number; sat: number } {
  const [r, g, b] = xyToRgb(point.color.xy.x, point.color.xy.y)
  return rgbToHueSat(r, g, b)
}

function resamplePoints(points: { hue: number; sat: number }[], targetCount: number): { hue: number; sat: number }[] {
  if (points.length === 0) return Array.from({ length: targetCount }, () => ({ hue: 0, sat: 0 }))
  if (points.length === targetCount) return points
  if (points.length < targetCount) {
    return Array.from({ length: targetCount }, (_, i) => points[Math.min(i, points.length - 1)])
  }
  return Array.from({ length: targetCount }, (_, i) => {
    const srcIndex = Math.round((i / (targetCount - 1)) * (points.length - 1))
    return points[srcIndex]
  })
}

export function LightEditDialog({
  open,
  initialHue,
  initialSat,
  initialCt,
  initialBri,
  initialColorMode,
  ctRange,
  gradient,
  onClose,
  onPickColor,
  onPickColorTemp,
  onPickBrightness,
  onPickGradient,
  lightConfig,
  onUnposition,
  room,
  name,
}: LightEditDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const wheelRef = useRef<HTMLDivElement>(null)
  const ctTrackRef = useRef<HTMLDivElement>(null)
  const ctMin = ctRange?.min ?? DEFAULT_CT_MIN
  const ctMax = ctRange?.max ?? DEFAULT_CT_MAX
  const gradientSig = gradientSignature(gradient)

  const [mode, setMode] = useState<'color' | 'white' | 'gradient'>(defaultMode(initialColorMode, gradient))
  const [hue, setHue] = useState(initialHue)
  const [sat, setSat] = useState(initialSat)
  const [ct, setCt] = useState(initialCt)
  const [bri, setBri] = useState(initialBri)
  const [dragging, setDragging] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [nameValue, setNameValue] = useState(name?.value ?? '')
  const lastCommittedNameRef = useRef(name?.value ?? '')

  const [gradientStyle, setGradientStyle] = useState<GradientStyle>(
    gradient ? styleForApiMode(gradient.mode, gradient.points.length) : 'linear',
  )
  const [gradientPoints, setGradientPoints] = useState<{ hue: number; sat: number }[]>(
    gradient ? gradient.points.map(pointToHueSat) : [],
  )
  const [reversed, setReversed] = useState(false)
  const [draggingPointIndex, setDraggingPointIndex] = useState<number | null>(null)
  const [fanOut, setFanOut] = useState<{ x: number; y: number; indices: number[] } | null>(null)
  const prevOpenRef = useRef(open)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    dialog.addEventListener('close', onClose)
    return () => dialog.removeEventListener('close', onClose)
  }, [onClose])

  useEffect(() => {
    const justOpened = open && !prevOpenRef.current
    prevOpenRef.current = open

    if (open) {
      if (justOpened) {
        // oxlint-disable-next-line react/set-state-in-effect
        setMode(defaultMode(initialColorMode, gradient))
      }
      // oxlint-disable-next-line react/set-state-in-effect -- resetting to the light's current state each time the dialog opens (or gradient data changes/arrives) is intentional here
      setHue(initialHue)
      // oxlint-disable-next-line react/set-state-in-effect
      setSat(initialSat)
      // oxlint-disable-next-line react/set-state-in-effect
      setCt(initialCt)
      // oxlint-disable-next-line react/set-state-in-effect
      setBri(initialBri)
      // oxlint-disable-next-line react/set-state-in-effect
      setError(null)
      // oxlint-disable-next-line react/set-state-in-effect
      setFanOut(null)
      // oxlint-disable-next-line react/set-state-in-effect
      setNameValue(name?.value ?? '')
      lastCommittedNameRef.current = name?.value ?? ''
      if (gradient) {
        const style = styleForApiMode(gradient.mode, gradient.points.length)
        // oxlint-disable-next-line react/set-state-in-effect
        setGradientStyle(style)
        // oxlint-disable-next-line react/set-state-in-effect
        setGradientPoints(gradient.points.map(pointToHueSat))
        // oxlint-disable-next-line react/set-state-in-effect
        setReversed(false)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialHue, initialSat, initialCt, initialBri, initialColorMode, gradientSig, name?.value])

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    if (dragging) return
    const dialog = dialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) dialog.close()
  }

  const runSave = async (fn: () => Promise<void>) => {
    setSaving(true)
    setError(null)
    try {
      await fn()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save')
    } finally {
      setSaving(false)
    }
  }

  const commitName = () => {
    const trimmed = nameValue.trim()
    if (!name || !trimmed || trimmed === lastCommittedNameRef.current) {
      setNameValue(name?.value ?? lastCommittedNameRef.current)
      return
    }
    lastCommittedNameRef.current = trimmed
    void runSave(() => name.onRename(trimmed))
  }

  const wheelPointFromEvent = (e: PointerEvent<HTMLDivElement>) => {
    const rect = wheelRef.current?.getBoundingClientRect()
    if (!rect) return null
    return fromWheelPoint(e.clientX - rect.left - RADIUS, e.clientY - rect.top - RADIUS)
  }

  const handleWheelDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    setDragging(true)
    const next = wheelPointFromEvent(e)
    if (next) {
      setHue(next.hue)
      setSat(next.sat)
    }
  }

  const handleWheelMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return
    const next = wheelPointFromEvent(e)
    if (next) {
      setHue(next.hue)
      setSat(next.sat)
    }
  }

  const handleWheelUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return
    setDragging(false)
    const next = wheelPointFromEvent(e)
    if (!next) return
    setHue(next.hue)
    setSat(next.sat)
    void runSave(() => onPickColor(next.hue, next.sat))
  }

  const sendGradient = (points: { hue: number; sat: number }[], style: GradientStyle) => {
    const ordered = compensateRandomPixelatedOrder(reversed ? [...points].reverse() : points, style)
    const apiPoints: GradientPoint[] = ordered.map((p) => {
      const [r, g, b] = hueSatToRgb(p.hue, p.sat)
      const [x, y] = rgbToXy(r, g, b)
      return { color: { xy: { x, y } } }
    })
    void runSave(() => onPickGradient(apiPoints, GRADIENT_STYLES[style].apiMode))
  }

  const nearestPointIndex = (hueVal: number, satVal: number) => {
    const target = toWheelPoint(hueVal, satVal)
    let bestIndex = 0
    let bestDist = Infinity
    gradientPoints.forEach((p, i) => {
      const pt = toWheelPoint(p.hue, p.sat)
      const dist = Math.hypot(pt.x - target.x, pt.y - target.y)
      if (dist < bestDist) {
        bestDist = dist
        bestIndex = i
      }
    })
    return bestIndex
  }

  const overlappingIndices = (x: number, y: number) => {
    return gradientPoints
      .map((p, i) => ({ i, pt: toWheelPoint(p.hue, p.sat) }))
      .filter(({ pt }) => Math.hypot(pt.x - x, pt.y - y) <= FAN_OUT_RADIUS)
      .map(({ i }) => i)
  }

  const handleGradientWheelDown = (e: PointerEvent<HTMLDivElement>) => {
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
    setDraggingPointIndex(index)
    setDragging(true)
    setGradientPoints((prev) => prev.map((p, i) => (i === index ? point : p)))
  }

  const handleGradientWheelMove = (e: PointerEvent<HTMLDivElement>) => {
    if (draggingPointIndex === null) return
    const rect = wheelRef.current?.getBoundingClientRect()
    if (!rect) return
    const point = fromWheelPoint(e.clientX - rect.left - RADIUS, e.clientY - rect.top - RADIUS)
    setGradientPoints((prev) => prev.map((p, i) => (i === draggingPointIndex ? point : p)))
  }

  const handleGradientWheelUp = () => {
    if (draggingPointIndex === null) return
    setDraggingPointIndex(null)
    setDragging(false)
    sendGradient(gradientPoints, gradientStyle)
  }

  const pickFromFanOut = (index: number, x: number, y: number) => {
    const point = fromWheelPoint(x - RADIUS, y - RADIUS)
    setGradientPoints((prev) => prev.map((p, i) => (i === index ? point : p)))
    setFanOut(null)
    setDraggingPointIndex(index)
    sendGradient(gradientPoints.map((p, i) => (i === index ? point : p)), gradientStyle)
  }

  const addGradientPoint = () => {
    if (gradientPoints.length >= GRADIENT_STYLES[gradientStyle].maxColors) return
    const last = gradientPoints[gradientPoints.length - 1] ?? { hue: 0, sat: 254 }
    const next = [...gradientPoints, last]
    setGradientPoints(next)
    setFanOut(null)
    sendGradient(next, gradientStyle)
  }

  const applyRandomRatio = (countA: number) => {
    const colorA = gradientPoints[0] ?? { hue: 0, sat: 254 }
    const colorB = gradientPoints[1] ?? gradientPoints[0] ?? { hue: 0, sat: 254 }
    const next = [...Array(countA).fill(colorA), ...Array(5 - countA).fill(colorB)]
    setGradientPoints(next)
    setFanOut(null)
    sendGradient(next, 'random')
  }

  const removeGradientPoint = (index: number) => {
    if (gradientPoints.length <= GRADIENT_STYLES[gradientStyle].minColors) return
    const next = gradientPoints.filter((_, i) => i !== index)
    setGradientPoints(next)
    setFanOut(null)
    setDraggingPointIndex(null)
    sendGradient(next, gradientStyle)
  }

  const changeGradientStyle = (style: GradientStyle) => {
    setGradientStyle(style)
    const { minColors, maxColors } = GRADIENT_STYLES[style]
    const targetCount = Math.min(maxColors, Math.max(minColors, gradientPoints.length))
    const resampled = resamplePoints(gradientPoints, targetCount)
    setGradientPoints(resampled)
    setReversed(false)
    setFanOut(null)
    sendGradient(resampled, style)
  }

  const toggleOrientation = () => {
    const next = !reversed
    setReversed(next)
    const ordered = compensateRandomPixelatedOrder(next ? [...gradientPoints].reverse() : gradientPoints, gradientStyle)
    void runSave(() => {
      const apiPoints: GradientPoint[] = ordered.map((p) => {
        const [r, g, b] = hueSatToRgb(p.hue, p.sat)
        const [x, y] = rgbToXy(r, g, b)
        return { color: { xy: { x, y } } }
      })
      return onPickGradient(apiPoints, GRADIENT_STYLES[gradientStyle].apiMode)
    })
  }

  const handleModeChange = (next: 'color' | 'white' | 'gradient') => {
    if (next === mode) return
    setMode(next)
    if (next === 'color') void runSave(() => onPickColor(hue, sat))
    else if (next === 'white') void runSave(() => onPickColorTemp(ct))
    else sendGradient(gradientPoints, gradientStyle)
  }

  const ctFromEvent = (e: PointerEvent<HTMLDivElement>) => {
    const rect = ctTrackRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0) return null
    const t = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
    return Math.round(ctMax - t * (ctMax - ctMin))
  }

  const handleCtDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    setDragging(true)
    const next = ctFromEvent(e)
    if (next !== null) setCt(next)
  }

  const handleCtMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return
    const next = ctFromEvent(e)
    if (next !== null) setCt(next)
  }

  const handleCtUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return
    setDragging(false)
    const next = ctFromEvent(e)
    if (next === null) return
    setCt(next)
    void runSave(() => onPickColorTemp(next))
  }

  const handleBriCommit = (value: number) => {
    setBri(value)
    void runSave(() => onPickBrightness(value))
  }

  const wheelCursor = toWheelPoint(hue, sat)
  const ctCursorPct = ((ctMax - ct) / (ctMax - ctMin)) * 100
  const previewColor = mode === 'color' ? rgbToCss(hueSatToRgb(hue, sat)) : rgbToCss(mirekToRgb(ct))
  const styleInfo = GRADIENT_STYLES[gradientStyle]
  const gradientSmooth = styleInfo.apiMode !== 'segmented_palette' && styleInfo.apiMode !== 'random_pixelated'
  const gradientPreview = gradientPreviewCss(gradientPoints, reversed, gradientSmooth)

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <h3>{lightConfig ? 'Edit light' : 'Color'}</h3>

      {name && (
        <label className="field">
          <span>Name</span>
          <input
            type="text"
            name="light-edit-name"
            value={nameValue}
            onChange={(e) => setNameValue(e.target.value)}
            onBlur={commitName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                commitName()
              }
            }}
          />
        </label>
      )}

      <div className="color-mode-tabs">
        <button
          type="button"
          className={mode === 'color' ? 'active' : undefined}
          onClick={() => handleModeChange('color')}
        >
          Color
        </button>
        <button
          type="button"
          className={mode === 'white' ? 'active' : undefined}
          onClick={() => handleModeChange('white')}
        >
          White
        </button>
        {gradient && (
          <button
            type="button"
            className={mode === 'gradient' ? 'active' : undefined}
            onClick={() => handleModeChange('gradient')}
          >
            Gradient
          </button>
        )}
      </div>

      {mode === 'gradient' && (
        <div className="gradient-style-tabs">
          {(Object.keys(GRADIENT_STYLES) as GradientStyle[]).map((style) => (
            <button
              type="button"
              key={style}
              className={gradientStyle === style ? 'active' : undefined}
              onClick={() => changeGradientStyle(style)}
            >
              {GRADIENT_STYLES[style].label}
            </button>
          ))}
        </div>
      )}

      <div className="color-picker-body">
        {mode === 'color' && (
          <div
            ref={wheelRef}
            className="color-wheel"
            onPointerDown={handleWheelDown}
            onPointerMove={handleWheelMove}
            onPointerUp={handleWheelUp}
          >
            <span
              className="color-wheel-cursor"
              style={{ left: wheelCursor.x, top: wheelCursor.y, background: rgbToCss(hueSatToRgb(hue, sat)) }}
              aria-hidden="true"
            />
          </div>
        )}

        {mode === 'gradient' && (
          <div
            ref={wheelRef}
            className="color-wheel"
            onPointerDown={handleGradientWheelDown}
            onPointerMove={handleGradientWheelMove}
            onPointerUp={handleGradientWheelUp}
          >
            {gradientPoints.map((p, i) => {
              if (fanOut?.indices.includes(i)) return null
              const pos = toWheelPoint(p.hue, p.sat)
              return (
                <span
                  key={i}
                  className={`color-wheel-pin${draggingPointIndex === i ? ' dragging' : ''}`}
                  style={{ left: pos.x, top: pos.y, background: rgbToCss(hueSatToRgb(p.hue, p.sat)) }}
                >
                  <span className="color-wheel-pin-label">{i + 1}</span>
                </span>
              )
            })}

            {fanOut && (
              <>
                {fanOut.indices.map((pointIndex, orderInFan) => {
                  const angle = (orderInFan / fanOut.indices.length) * 2 * Math.PI - Math.PI / 2
                  const optX = fanOut.x + FAN_OUT_OPTION_RADIUS * Math.cos(angle)
                  const optY = fanOut.y + FAN_OUT_OPTION_RADIUS * Math.sin(angle)
                  const p = gradientPoints[pointIndex]
                  return (
                    <button
                      type="button"
                      key={pointIndex}
                      className="color-wheel-pin color-wheel-fanout-option"
                      style={{ left: optX, top: optY, background: rgbToCss(hueSatToRgb(p.hue, p.sat)) }}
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
        )}

        {mode === 'white' && (
          <div
            ref={ctTrackRef}
            className="ct-track"
            style={{ background: ctGradientCss(ctMin, ctMax) }}
            onPointerDown={handleCtDown}
            onPointerMove={handleCtMove}
            onPointerUp={handleCtUp}
          >
            <span
              className="ct-track-cursor"
              style={{ left: `${ctCursorPct}%`, background: rgbToCss(mirekToRgb(ct)) }}
              aria-hidden="true"
            />
          </div>
        )}

        {mode !== 'gradient' && <span className="color-preview-swatch" style={{ background: previewColor }} aria-hidden="true" />}
      </div>

      {mode === 'gradient' && (
        <span className="gradient-preview-swatch" style={{ background: gradientPreview }} aria-hidden="true" />
      )}

      {mode === 'gradient' && (
        <button type="button" className="gradient-orientation-button" onClick={toggleOrientation}>
          ⇄ Reverse orientation
        </button>
      )}

      {mode === 'gradient' && (
        <div className="gradient-color-row">
          {gradientPoints.map((p, i) => (
            <button
              key={i}
              type="button"
              className="gradient-color-swatch"
              style={{ background: rgbToCss(hueSatToRgb(p.hue, p.sat)) }}
              onClick={() => removeGradientPoint(i)}
              disabled={gradientPoints.length <= GRADIENT_STYLES[gradientStyle].minColors}
              aria-label={`Remove color ${i + 1}`}
            >
              −
            </button>
          ))}
          {gradientPoints.length < GRADIENT_STYLES[gradientStyle].maxColors && (
            <button type="button" className="gradient-color-add" onClick={addGradientPoint} aria-label="Add color">
              +
            </button>
          )}
        </div>
      )}

      {mode === 'gradient' && gradientStyle === 'random' && (
        <div className="gradient-random-ratio-row">
          <span className="field-hint">Pattern (color 1 : color 2) --</span>
          {[4, 3, 2, 1].map((countA) => (
            <button type="button" key={countA} onClick={() => applyRandomRatio(countA)}>
              {countA}:{5 - countA}
            </button>
          ))}
        </div>
      )}

      <label className="field brightness-field">
        <span>Brightness ({Math.round((bri / 254) * 100)}%)</span>
        <input
          type="range"
          name="light-edit-brightness"
          min={1}
          max={254}
          value={bri}
          onChange={(e) => setBri(Number(e.target.value))}
          onPointerUp={(e) => handleBriCommit(Number((e.target as HTMLInputElement).value))}
        />
      </label>

      {room && (
        <label className="field">
          <span>Room</span>
          <select
            name="light-edit-room"
            value={room.currentRoomId}
            onChange={(e) => void runSave(() => room.onPickRoom(e.target.value))}
          >
            {room.rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
      )}

      {lightConfig && (
        <LightConfigFields
          initialFunction={lightConfig.initialFunction}
          initialPowerupPreset={lightConfig.initialPowerupPreset}
          onPickFunction={lightConfig.onPickFunction}
          onPickPowerup={lightConfig.onPickPowerup}
        />
      )}

      {error && (
        <p role="alert" className="field">
          {error}
        </p>
      )}
      {saving && <p className="field-hint">Saving…</p>}

      <div className="dialog-actions">
        {onUnposition && (
          <button type="button" className="button-danger" onClick={() => void runSave(onUnposition)}>
            Remove from canvas
          </button>
        )}
        <button type="button" onClick={() => dialogRef.current?.close()}>
          Done
        </button>
      </div>
    </dialog>
  )
}
