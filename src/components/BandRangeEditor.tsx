import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import type { BandShape, FrequencyBand } from '../lib/audioReactive'
import { musicSyncEngine } from '../lib/musicSyncEngine'
import { drawFrequencyBars, freqToX, traceBandShapePath, xToFreq } from '../lib/musicVisualizerCanvas'

const CANVAS_WIDTH = 480
const CANVAS_HEIGHT = 90
const EDGE_HIT_PX = 10
const SNAP_PX = 6
const MIN_FREQ_HZ = 20
const MAX_FREQ_HZ = 16000
const MIN_BAND_HZ = 20

type DragMode = 'move' | 'resize-lo' | 'resize-hi'

interface BandRangeEditorProps {
  band: FrequencyBand
  siblingBands: FrequencyBand[]
  onChange: (patch: Partial<FrequencyBand>) => void
}

function snapFreq(freqHz: number, width: number, candidates: number[]): number {
  const x = freqToX(freqHz, width)
  let best = freqHz
  let bestDist = SNAP_PX
  for (const candidate of candidates) {
    const dist = Math.abs(freqToX(candidate, width) - x)
    if (dist < bestDist) {
      best = candidate
      bestDist = dist
    }
  }
  return best
}

function hitMode(x: number, x0: number, x1: number): DragMode | null {
  if (Math.abs(x - x0) <= EDGE_HIT_PX) return 'resize-lo'
  if (Math.abs(x - x1) <= EDGE_HIT_PX) return 'resize-hi'
  if (x > x0 && x < x1) return 'move'
  return null
}

const NEXT_SHAPE: Record<BandShape, BandShape> = {
  flat: 'ramp-up',
  'ramp-up': 'ramp-down',
  'ramp-down': 'hull',
  hull: 'flat',
}

const SHAPE_LABEL: Record<BandShape, string> = {
  flat: 'Flat',
  'ramp-up': 'Ramp (rising)',
  'ramp-down': 'Ramp (falling)',
  hull: 'Hull',
}

export function BandRangeEditor({ band, siblingBands, onChange }: BandRangeEditorProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const bandRef = useRef(band)
  useEffect(() => {
    bandRef.current = band
  })
  const dragRef = useRef<{ pointerId: number; mode: DragMode } | null>(null)

  useEffect(() => {
    return musicSyncEngine.onFrame((data, nyquist) => {
      const canvas = canvasRef.current
      const ctx = canvas?.getContext('2d')
      if (!canvas || !ctx) return
      drawFrequencyBars(ctx, data, nyquist, canvas.width, canvas.height)
      const current = bandRef.current
      const x0 = freqToX(current.freqLo, canvas.width)
      const x1 = freqToX(current.freqHi, canvas.width)
      traceBandShapePath(ctx, current.shape, x0, x1, canvas.height)
      ctx.fillStyle = 'rgba(255, 255, 255, 0.18)'
      ctx.fill()
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)'
      ctx.lineWidth = 1.5
      ctx.stroke()
    })
  }, [])

  const snapCandidates = [MIN_FREQ_HZ, MAX_FREQ_HZ, ...siblingBands.flatMap((b) => [b.freqLo, b.freqHi])]

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas || e.button !== 0) return
    const rect = canvas.getBoundingClientRect()
    const x = ((e.clientX - rect.left) / rect.width) * canvas.width
    const x0 = freqToX(band.freqLo, canvas.width)
    const x1 = freqToX(band.freqHi, canvas.width)
    const mode = hitMode(x, x0, x1)
    if (!mode) return
    canvas.setPointerCapture(e.pointerId)
    dragRef.current = { pointerId: e.pointerId, mode }
  }

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const x = ((e.clientX - rect.left) / rect.width) * canvas.width

    const drag = dragRef.current
    if (!drag || drag.pointerId !== e.pointerId) {
      const x0 = freqToX(band.freqLo, canvas.width)
      const x1 = freqToX(band.freqHi, canvas.width)
      const mode = hitMode(x, x0, x1)
      canvas.style.cursor = mode === 'move' ? 'grab' : mode ? 'ew-resize' : 'default'
      return
    }

    const freq = Math.max(MIN_FREQ_HZ, Math.min(MAX_FREQ_HZ, xToFreq(x, canvas.width)))
    if (drag.mode === 'resize-lo') {
      const next = snapFreq(Math.min(freq, band.freqHi - MIN_BAND_HZ), canvas.width, snapCandidates)
      onChange({ freqLo: Math.round(next) })
    } else if (drag.mode === 'resize-hi') {
      const next = snapFreq(Math.max(freq, band.freqLo + MIN_BAND_HZ), canvas.width, snapCandidates)
      onChange({ freqHi: Math.round(next) })
    } else {
      const widthRatio = band.freqHi / band.freqLo
      let nextLo = freq
      let nextHi = nextLo * widthRatio
      if (nextHi > MAX_FREQ_HZ) {
        nextHi = MAX_FREQ_HZ
        nextLo = nextHi / widthRatio
      }
      if (nextLo < MIN_FREQ_HZ) {
        nextLo = MIN_FREQ_HZ
        nextHi = nextLo * widthRatio
      }
      onChange({ freqLo: Math.round(nextLo), freqHi: Math.round(nextHi) })
    }
  }

  const handlePointerFinish = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current?.pointerId !== e.pointerId) return
    dragRef.current = null
  }

  return (
    <div className="band-range-editor">
      <canvas
        ref={canvasRef}
        width={CANVAS_WIDTH}
        height={CANVAS_HEIGHT}
        className="band-range-canvas"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerFinish}
        onPointerCancel={handlePointerFinish}
      />
      <button
        type="button"
        className="band-range-shape-button"
        title={`Shape: ${SHAPE_LABEL[band.shape]} (click to cycle)`}
        onClick={() => onChange({ shape: NEXT_SHAPE[band.shape] })}
      >
        {SHAPE_LABEL[band.shape]}
      </button>
    </div>
  )
}
