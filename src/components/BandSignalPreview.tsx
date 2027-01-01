import { useEffect, useRef } from 'react'
import type { WaveLightDesign } from '../lib/audioReactive'
import { musicSyncEngine } from '../lib/musicSyncEngine'

const CANVAS_WIDTH = 325
const CANVAS_HEIGHT = 85
const WINDOW_MS = 4000

export function BandSignalPreview({ design }: { design: WaveLightDesign }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const designRef = useRef(design)
  useEffect(() => {
    designRef.current = design
  })

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    let rafId: number
    const draw = (now: number) => {
      const { width, height } = canvas
      ctx.clearRect(0, 0, width, height)
      const signal = musicSyncEngine.getBandWaveSignal(designRef.current, now)
      if (signal) {
        ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#7ce3cf'
        ctx.lineWidth = 1.5
        ctx.beginPath()
        for (const { t, value } of signal) {
          if (now - t > WINDOW_MS) continue
          ctx.lineTo(width - ((now - t) / WINDOW_MS) * width, height - 3 - value * (height - 6))
        }
        ctx.stroke()
      } else {
        ctx.font = '11px sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillStyle = 'rgba(255, 255, 255, 0.5)'
        ctx.fillText('Start a capture and switch this rack on', width / 2, height / 2)
      }
      rafId = requestAnimationFrame(draw)
    }
    rafId = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(rafId)
  }, [])

  return <canvas ref={canvasRef} width={CANVAS_WIDTH} height={CANVAS_HEIGHT} className="modulator-preview-canvas" />
}
