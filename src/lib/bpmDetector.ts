const SAMPLE_RATE_HZ = 50
const SAMPLE_INTERVAL_MS = 1000 / SAMPLE_RATE_HZ
export const MIN_BPM = 60
export const MAX_BPM = 200
export const HISTORY_MS = 6000

export interface BpmEstimate {
  bpm: number | null
  confidence: number
  periodMs: number | null
}

function resample(history: { t: number; energy: number }[], now: number): number[] {
  if (history.length < 2) return []
  const startT = history[0].t
  const count = Math.floor((now - startT) / SAMPLE_INTERVAL_MS)
  if (count < 2) return []
  const out: number[] = new Array(count)
  let i = 0
  for (let k = 0; k < count; k++) {
    const t = startT + k * SAMPLE_INTERVAL_MS
    while (i < history.length - 2 && history[i + 1].t < t) i++
    const a = history[i]
    const b = history[Math.min(i + 1, history.length - 1)]
    const span = b.t - a.t
    const frac = span > 0 ? (t - a.t) / span : 0
    out[k] = a.energy + (b.energy - a.energy) * frac
  }
  return out
}

function autocorrelationAt(signal: number[], mean: number, lagSamples: number): number {
  let sum = 0
  let norm = 0
  for (let i = 0; i + lagSamples < signal.length; i++) {
    const a = signal[i] - mean
    const b = signal[i + lagSamples] - mean
    sum += a * b
    norm += a * a
  }
  return norm > 0 ? sum / norm : 0
}

const HARMONIC_WEIGHTS: { multiple: number; weight: number }[] = [
  { multiple: 2, weight: 0.5 },
  { multiple: 3, weight: 1 / 3 },
]

export function estimateBpm(
  history: { t: number; energy: number }[],
  now: number,
  minBpm: number = MIN_BPM,
  maxBpm: number = MAX_BPM,
): BpmEstimate {
  const signal = resample(history, now)
  const minLag = Math.round(60000 / maxBpm / SAMPLE_INTERVAL_MS)
  const maxLag = Math.round(60000 / minBpm / SAMPLE_INTERVAL_MS)
  if (signal.length < maxLag * 2) return { bpm: null, confidence: 0, periodMs: null }

  const mean = signal.reduce((a, b) => a + b, 0) / signal.length
  const scores = new Map<number, number>()
  const scoreAt = (lag: number): number => {
    let cached = scores.get(lag)
    if (cached === undefined) {
      cached = autocorrelationAt(signal, mean, lag)
      scores.set(lag, cached)
    }
    return cached
  }

  let bestLag = minLag
  let bestFoldedScore = -Infinity
  let bestRawScore = -Infinity
  for (let lag = minLag; lag <= maxLag; lag++) {
    const rawScore = scoreAt(lag)
    let foldedScore = rawScore
    for (const { multiple, weight } of HARMONIC_WEIGHTS) {
      const harmonicLag = lag * multiple
      if (harmonicLag <= maxLag) foldedScore += scoreAt(harmonicLag) * weight
    }
    if (foldedScore > bestFoldedScore) {
      bestFoldedScore = foldedScore
      bestRawScore = rawScore
      bestLag = lag
    }
  }
  const periodMs = bestLag * SAMPLE_INTERVAL_MS
  return { bpm: 60000 / periodMs, confidence: Math.max(0, Math.min(1, bestRawScore)), periodMs }
}

export function clampPeriodMs(periodMs: number, minBpm: number = MIN_BPM, maxBpm: number = MAX_BPM): number {
  const minPeriodMs = 60000 / maxBpm
  const maxPeriodMs = 60000 / minBpm
  return Math.max(minPeriodMs, Math.min(maxPeriodMs, periodMs))
}

export function findRecentPeakTime(history: { t: number; energy: number }[], now: number, windowMs: number): number {
  const cutoff = now - windowMs
  let bestT = now
  let bestEnergy = -Infinity
  for (const { t, energy } of history) {
    if (t < cutoff) continue
    if (energy > bestEnergy) {
      bestEnergy = energy
      bestT = t
    }
  }
  return bestT
}
