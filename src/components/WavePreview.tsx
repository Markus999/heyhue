import { useEffect, useRef, type MouseEvent } from 'react'
import { resolveWaveColor, waveDelayMs, type WaveLightDesign } from '../lib/audioReactive'
import { musicSyncEngine } from '../lib/musicSyncEngine'
import { FLOOR, lerp, type RoomAspectExtents } from '../lib/musicTerrainCanvas'

const BASE_WIDTH = 320
const MIN_ASPECT = 0.4
const MAX_ASPECT = 2.5
const MARGIN_FRACTION = 0.82

export interface WaveLightPoint {
  id: string
  name: string
  x: number
  z: number
}

export function WavePreview({
  design,
  roomAspect,
  lights,
  onPickOrigin,
}: {
  design: WaveLightDesign
  roomAspect?: RoomAspectExtents
  lights: WaveLightPoint[]
  onPickOrigin?: (x: number, z: number) => void
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const { xExtent, zExtent } = roomAspect ?? { xExtent: 1, zExtent: 1 }
  const aspect = Math.min(MAX_ASPECT, Math.max(MIN_ASPECT, zExtent / (xExtent || 1)))
  const canvasWidth = BASE_WIDTH
  const canvasHeight = Math.round(BASE_WIDTH * aspect)
  const scale = (canvasWidth / 2 / xExtent) * MARGIN_FRACTION
  const centerX = canvasWidth / 2
  const centerY = canvasHeight / 2
  const toCanvas = (x: number, z: number) => ({ x: centerX + x * scale, y: centerY + z * scale })

  const propsRef = useRef({ design, xExtent, zExtent, lights })
  useEffect(() => {
    propsRef.current = { design, xExtent, zExtent, lights }
  })

  const handleClick = (e: MouseEvent<HTMLCanvasElement>) => {
    if (!onPickOrigin) return
    const canvas = canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const px = ((e.clientX - rect.left) / rect.width) * canvasWidth
    const py = ((e.clientY - rect.top) / rect.height) * canvasHeight
    const x = Math.max(-xExtent, Math.min(xExtent, (px - centerX) / scale))
    const z = Math.max(-zExtent, Math.min(zExtent, (py - centerY) / scale))
    onPickOrigin(x, z)
  }

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    let rafId: number

    const draw = (now: number) => {
      const p = propsRef.current
      const live = musicSyncEngine.liveWave(p.design, now)
      const geom = live.wave
      const hasSignal = geom.source === 'pulse' || musicSyncEngine.getBandWaveSignal(p.design, now) !== null
      const { colorSource } = p.design
      const colors = colorSource.kind === 'fixed' ? [colorSource.color] : colorSource.kind === 'multi' ? colorSource.colors : []

      ctx.clearRect(0, 0, canvasWidth, canvasHeight)

      const topLeft = toCanvas(-p.xExtent, -p.zExtent)
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)'
      ctx.lineWidth = 1.5
      ctx.strokeRect(topLeft.x, topLeft.y, p.xExtent * scale * 2, p.zExtent * scale * 2)

      let fallbackRgb: { r: number; g: number; b: number } | null = null
      if (colors.length === 0) {
        const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#7ce3cf'
        const [ar, ag, ab] = (accent.match(/\d+/g) ?? ['124', '227', '207']).map(Number)
        fallbackRgb = { r: ar, g: ag, b: ab }
      }
      const cols = geom.gridSteps
      const cellSize = (2 * scale) / cols
      ctx.save()
      ctx.beginPath()
      ctx.rect(topLeft.x, topLeft.y, p.xExtent * scale * 2, p.zExtent * scale * 2)
      ctx.clip()
      for (let gi = 0; gi < cols; gi++) {
        const gx = -1 + (2 * gi + 1) / cols
        for (let gj = 0; gj < cols; gj++) {
          const gz = -1 + (2 * gj + 1) / cols
          const position = { x: gx, z: gz }
          const value = hasSignal ? musicSyncEngine.sampleLiveWave(live, now, position) : 0
          const color = fallbackRgb ?? (colors.length > 1 ? resolveWaveColor(geom, waveDelayMs(geom, position).distance, colors) : colors[0])
          const cell = toCanvas(gx, gz)
          const r = lerp(FLOOR.r, color.r, value)
          const g = lerp(FLOOR.g, color.g, value)
          const b = lerp(FLOOR.b, color.b, value)
          ctx.fillStyle = `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`
          ctx.fillRect(cell.x - cellSize / 2, cell.y - cellSize / 2, cellSize + 0.5, cellSize + 0.5)
        }
      }
      ctx.restore()

      if (geom.waveForm === 'linear') {
        const angleRad = (geom.angleDeg * Math.PI) / 180
        const dirX = Math.cos(angleRad)
        const dirZ = Math.sin(angleRad)
        const arrowLen = scale * 0.9
        const tip = toCanvas(dirX * (arrowLen / scale), dirZ * (arrowLen / scale))
        const tail = toCanvas(-dirX * (arrowLen / scale), -dirZ * (arrowLen / scale))
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)'
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.moveTo(tail.x, tail.y)
        ctx.lineTo(tip.x, tip.y)
        ctx.stroke()
        const headAngle = Math.atan2(tip.y - tail.y, tip.x - tail.x)
        for (const side of [-1, 1]) {
          const a = headAngle + side * (Math.PI * 0.8)
          ctx.beginPath()
          ctx.moveTo(tip.x, tip.y)
          ctx.lineTo(tip.x + Math.cos(a) * 6, tip.y + Math.sin(a) * 6)
          ctx.stroke()
        }
      } else {
        const origin = toCanvas(geom.originX, geom.originZ)
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)'
        ctx.lineWidth = 1.5
        for (const r of [0.22, 0.4]) {
          ctx.beginPath()
          ctx.arc(origin.x, origin.y, r * scale, 0, Math.PI * 2)
          ctx.stroke()
        }
        ctx.fillStyle = 'rgba(255, 255, 255, 0.9)'
        ctx.beginPath()
        ctx.arc(origin.x, origin.y, 3, 0, Math.PI * 2)
        ctx.fill()
      }

      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
      for (const light of p.lights) {
        const pos = toCanvas(light.x, light.z)
        ctx.beginPath()
        ctx.arc(pos.x, pos.y, 2.5, 0, Math.PI * 2)
        ctx.fill()
      }

      rafId = requestAnimationFrame(draw)
    }
    rafId = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(rafId)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only restarts the rAF loop when the backing canvas size itself changes (derives from roomAspect alone, which changes rarely); every knob is read fresh via propsRef above instead, so a live-dragged knob animates smoothly rather than restarting/stuttering on every change event
  }, [canvasWidth, canvasHeight])

  return (
    <canvas
      ref={canvasRef}
      width={canvasWidth}
      height={canvasHeight}
      className={`wave-preview-room-canvas${onPickOrigin ? ' wave-preview-room-canvas-clickable' : ''}`}
      onClick={handleClick}
      title={onPickOrigin ? 'Click to set the wave’s starting point' : 'Every light in this area, at its own real position'}
    />
  )
}
