import { useEffect, useRef } from 'react'
import { effectiveModulatorSample, formatBeatInterval, modulatorOutput, optionForModulator, resolveBeatSync, sampleModulator, type Modulator } from '../lib/audioReactive'
import { musicSyncEngine } from '../lib/musicSyncEngine'

const CANVAS_WIDTH = 325
const CANVAS_HEIGHT = 85

export function ModulatorPreview({ modulator, optionLabels }: { modulator: Modulator; optionLabels?: readonly string[] }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const modRef = useRef(modulator)
  const optionLabelsRef = useRef(optionLabels)
  useEffect(() => {
    modRef.current = modulator
    optionLabelsRef.current = optionLabels
  })

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    let rafId: number

    const draw = (now: number) => {
      const mod = modRef.current
      const width = canvas.width
      const height = canvas.height
      const midY = height / 2
      const amplitude = midY - 3
      const beat = mod.syncToBeat ? musicSyncEngine.getCurrentBeatSync() : null
      const sync = resolveBeatSync(mod, now, beat)
      const synced = sync !== null
      const effectiveRateHz = sync ? sync.rateHz : mod.rateHz
      const periodMs = 1000 / effectiveRateHz
      const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#7ce3cf'

      ctx.clearRect(0, 0, width, height)

      const lanes = optionLabelsRef.current
      if (lanes) {
        const current = optionForModulator(modulatorOutput(mod, effectiveModulatorSample(mod, now, beat)), lanes.length)
        const laneTop = (i: number) => (i >= lanes.length ? 0 : i <= 0 ? height : midY - ((i / lanes.length) * 2 - 1) * amplitude)
        ctx.font = '11px sans-serif'
        ctx.textAlign = 'right'
        ctx.textBaseline = 'middle'
        lanes.forEach((label, i) => {
          const top = laneTop(i + 1)
          const bottom = laneTop(i)
          if (i === current) {
            ctx.globalAlpha = 0.18
            ctx.fillStyle = accent
            ctx.fillRect(0, top, width, bottom - top)
            ctx.globalAlpha = 1
          }
          ctx.fillStyle = i === current ? accent : 'rgba(255, 255, 255, 0.45)'
          ctx.fillText(label, width - 5, (top + bottom) / 2)
          if (i > 0) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.25)'
            ctx.fillRect(0, bottom, width, 1)
          }
        })
        ctx.textAlign = 'left'
      }

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(0, midY)
      ctx.lineTo(width, midY)
      ctx.stroke()

      const phaseMs = sync ? sync.elapsedMs : now % periodMs
      const dotX = (phaseMs / periodMs) * width
      const dotValue = modulatorOutput(mod, effectiveModulatorSample(mod, now, beat))
      const dotY = midY - dotValue * amplitude

      ctx.strokeStyle = synced ? accent : 'rgba(255, 255, 255, 0.7)'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      if (mod.shape === 'random-steps') {
        ctx.moveTo(0, dotY)
        ctx.lineTo(width, dotY)
      } else {
        for (let x = 0; x <= width; x++) {
          const t = (x / width) * periodMs
          const value = modulatorOutput(mod, sampleModulator({ ...mod, rateHz: effectiveRateHz }, t))
          const y = midY - value * amplitude
          if (x === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
      }
      ctx.stroke()
      ctx.fillStyle = accent
      ctx.beginPath()
      ctx.arc(dotX, dotY, 2.5, 0, Math.PI * 2)
      ctx.fill()

      if (mod.syncToBeat) {
        ctx.font = '9px sans-serif'
        ctx.textBaseline = 'top'
        ctx.fillStyle = synced ? accent : 'rgba(255, 255, 255, 0.5)'
        ctx.fillText(synced && beat ? `${Math.round(beat.bpm)} BPM · ${formatBeatInterval(mod.syncEveryBeats ?? 1)}` : 'waiting for tempo…', 2, 2)
      }

      rafId = requestAnimationFrame(draw)
    }
    rafId = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(rafId)
  }, [])

  return <canvas ref={canvasRef} width={CANVAS_WIDTH} height={CANVAS_HEIGHT} className="modulator-preview-canvas" />
}
