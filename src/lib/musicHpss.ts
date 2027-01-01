const TIME_MEDIAN_FRAMES = 17
const FREQ_MEDIAN_BINS = 17

export interface HpssRingBuffer {
  frames: Uint8Array[]
  writeIndex: number
  filled: number
  scratch: Uint8Array
}

export function createHpssRingBuffer(binCount: number): HpssRingBuffer {
  return {
    frames: Array.from({ length: TIME_MEDIAN_FRAMES }, () => new Uint8Array(binCount)),
    writeIndex: 0,
    filled: 0,
    scratch: new Uint8Array(Math.max(TIME_MEDIAN_FRAMES, FREQ_MEDIAN_BINS)),
  }
}

export function pushHpssFrame(buffer: HpssRingBuffer, data: Uint8Array): void {
  buffer.frames[buffer.writeIndex].set(data)
  buffer.writeIndex = (buffer.writeIndex + 1) % buffer.frames.length
  buffer.filled = Math.min(buffer.filled + 1, buffer.frames.length)
}

function medianOfScratch(scratch: Uint8Array, length: number): number {
  for (let i = 1; i < length; i++) {
    const key = scratch[i]
    let j = i - 1
    while (j >= 0 && scratch[j] > key) {
      scratch[j + 1] = scratch[j]
      j--
    }
    scratch[j + 1] = key
  }
  const mid = Math.floor(length / 2)
  return length % 2 === 0 ? Math.round((scratch[mid - 1] + scratch[mid]) / 2) : scratch[mid]
}

export function computeHpss(buffer: HpssRingBuffer): { harmonic: Uint8Array; percussive: Uint8Array } {
  const binCount = buffer.frames[0].length
  const harmonic = new Uint8Array(binCount)
  const percussive = new Uint8Array(binCount)
  const frameCount = buffer.filled
  const mostRecentIndex = (buffer.writeIndex - 1 + buffer.frames.length) % buffer.frames.length
  const currentFrame = buffer.frames[mostRecentIndex]
  const { scratch } = buffer
  const halfFreqWindow = Math.floor(Math.min(FREQ_MEDIAN_BINS, binCount) / 2)

  for (let bin = 0; bin < binCount; bin++) {
    for (let f = 0; f < frameCount; f++) scratch[f] = buffer.frames[f][bin]
    harmonic[bin] = medianOfScratch(scratch, frameCount)

    let freqCount = 0
    for (let d = -halfFreqWindow; d <= halfFreqWindow; d++) {
      const idx = bin + d
      if (idx >= 0 && idx < binCount) scratch[freqCount++] = currentFrame[idx]
    }
    percussive[bin] = medianOfScratch(scratch, freqCount)
  }

  return { harmonic, percussive }
}
