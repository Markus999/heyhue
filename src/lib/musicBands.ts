import type { BandShape } from './audioReactive'

function shapeWeight(shape: BandShape, t: number): number {
  switch (shape) {
    case 'ramp-up':
      return t
    case 'ramp-down':
      return 1 - t
    case 'hull':
      return 1 - Math.abs(2 * t - 1)
    default:
      return 1
  }
}

export function bandEnergy(
  data: Uint8Array,
  nyquist: number,
  freqLo: number,
  freqHi: number,
  shape: BandShape = 'flat',
): number {
  const binLo = Math.floor((freqLo / nyquist) * data.length)
  const binHi = Math.max(binLo + 1, Math.floor((freqHi / nyquist) * data.length))
  const span = Math.max(1, binHi - binLo)
  let weightedSum = 0
  let weightTotal = 0
  for (let bin = binLo; bin < binHi && bin < data.length; bin++) {
    const t = (bin - binLo) / span
    const w = shapeWeight(shape, t)
    weightedSum += data[bin] * w
    weightTotal += w
  }
  return weightTotal > 0 ? weightedSum / weightTotal / 255 : 0
}

export function stepEnvelope(current: number, target: number, elapsedMs: number, attackMs: number, releaseMs: number): number {
  const tau = target > current ? attackMs : releaseMs
  if (tau <= 0) return target
  const alpha = 1 - Math.exp(-elapsedMs / tau)
  return current + (target - current) * alpha
}
