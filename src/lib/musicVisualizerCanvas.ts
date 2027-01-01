import type { BandShape } from './audioReactive'
import { bandEnergy } from './musicBands'

const BAR_COUNT = 64
const MIN_FREQ_HZ = 20
const MAX_FREQ_HZ = 16000
const GRID_SPACING_PX = 20

export function readVisualizerPalette() {
  const root = getComputedStyle(document.documentElement)
  const bg = root.getPropertyValue('--bg').trim() || '#0b0c10'
  const grid = root.getPropertyValue('--border').trim() || 'rgba(255, 255, 255, 0.15)'
  const glow = root.getPropertyValue('--glow').trim()
  const bar = glow || root.getPropertyValue('--accent').trim() || '#7ce3cf'
  return { bg, grid, bar, glow }
}

export function drawFrequencyBars(
  ctx: CanvasRenderingContext2D,
  data: Uint8Array<ArrayBuffer>,
  nyquist: number,
  width: number,
  height: number,
) {
  const { bg, grid, bar, glow } = readVisualizerPalette()

  ctx.clearRect(0, 0, width, height)
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, width, height)

  ctx.strokeStyle = grid
  ctx.lineWidth = 1
  ctx.globalAlpha = 0.5
  for (let x = GRID_SPACING_PX; x < width; x += GRID_SPACING_PX) {
    ctx.beginPath()
    ctx.moveTo(x + 0.5, 0)
    ctx.lineTo(x + 0.5, height)
    ctx.stroke()
  }
  for (let y = GRID_SPACING_PX; y < height; y += GRID_SPACING_PX) {
    ctx.beginPath()
    ctx.moveTo(0, y + 0.5)
    ctx.lineTo(width, y + 0.5)
    ctx.stroke()
  }
  ctx.globalAlpha = 1

  const centerY = height / 2
  const maxFreq = Math.min(nyquist, MAX_FREQ_HZ)
  const barWidth = width / BAR_COUNT

  ctx.fillStyle = bar
  if (glow) {
    ctx.shadowColor = glow
    ctx.shadowBlur = 10
  } else {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.5)'
    ctx.shadowBlur = 6
    ctx.shadowOffsetY = 3
  }

  for (let i = 0; i < BAR_COUNT; i++) {
    const freqLo = MIN_FREQ_HZ * (maxFreq / MIN_FREQ_HZ) ** (i / BAR_COUNT)
    const freqHi = MIN_FREQ_HZ * (maxFreq / MIN_FREQ_HZ) ** ((i + 1) / BAR_COUNT)
    const magnitude = bandEnergy(data, nyquist, freqLo, freqHi)
    const halfHeight = magnitude * centerY

    ctx.fillRect(i * barWidth, centerY - halfHeight, Math.max(1, barWidth - 1), Math.max(1, halfHeight * 2))
  }

  ctx.shadowBlur = 0
  ctx.shadowOffsetY = 0
}

export function freqToX(freq: number, width: number): number {
  const clamped = Math.max(MIN_FREQ_HZ, Math.min(MAX_FREQ_HZ, freq))
  return (Math.log(clamped / MIN_FREQ_HZ) / Math.log(MAX_FREQ_HZ / MIN_FREQ_HZ)) * width
}

export function xToFreq(x: number, width: number): number {
  const t = Math.max(0, Math.min(1, x / width))
  return MIN_FREQ_HZ * (MAX_FREQ_HZ / MIN_FREQ_HZ) ** t
}

export function traceBandShapePath(ctx: CanvasRenderingContext2D, shape: BandShape, x0: number, x1: number, height: number) {
  const centerY = height / 2
  ctx.beginPath()
  switch (shape) {
    case 'ramp-up':
      ctx.moveTo(x0, centerY)
      ctx.lineTo(x1, 0)
      ctx.lineTo(x1, height)
      break
    case 'ramp-down':
      ctx.moveTo(x0, 0)
      ctx.lineTo(x0, height)
      ctx.lineTo(x1, centerY)
      break
    case 'hull': {
      const xm = (x0 + x1) / 2
      ctx.moveTo(x0, centerY)
      ctx.lineTo(xm, 0)
      ctx.lineTo(x1, centerY)
      ctx.lineTo(xm, height)
      break
    }
    default:
      ctx.rect(x0, 0, x1 - x0, height)
  }
  ctx.closePath()
}

export function drawBandOverlay(
  ctx: CanvasRenderingContext2D,
  bands: { id: string; label: string; freqLo: number; freqHi: number; shape: BandShape }[],
  resolvedColors: Map<string, { r: number; g: number; b: number }>,
  width: number,
  height: number,
) {
  ctx.save()
  ctx.font = '10px sans-serif'
  ctx.textBaseline = 'top'
  for (const band of bands) {
    const x0 = freqToX(band.freqLo, width)
    const x1 = freqToX(band.freqHi, width)
    const c = resolvedColors.get(band.id)
    const rgb = c ? `${c.r}, ${c.g}, ${c.b}` : '255, 255, 255'

    traceBandShapePath(ctx, band.shape, x0, x1, height)
    ctx.fillStyle = `rgba(${rgb}, 0.16)`
    ctx.fill()
    ctx.strokeStyle = `rgba(${rgb}, 0.6)`
    ctx.lineWidth = 1
    ctx.stroke()
    ctx.fillStyle = `rgb(${rgb})`
    ctx.fillText(band.label, x0 + 3, 3)
  }
  ctx.restore()
}
