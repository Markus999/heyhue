import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { setEntertainmentChannels } from './entertainment.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const CAVA_CONFIG_PATH = path.join(__dirname, '.cava-desktop-audio.conf')

const BAR_COUNT = 16

let cavaProcess = null
let stdoutBuffer = ''
const subscribers = new Map()

function ensureCavaConfig() {
  fs.writeFileSync(
    CAVA_CONFIG_PATH,
    `[general]
bars = ${BAR_COUNT}
framerate = 30

[input]
method = pipewire

[output]
method = raw
raw_target = /dev/stdout
data_format = ascii
ascii_max_range = 255
bar_delimiter = 59
frame_delimiter = 10
`,
  )
}

function hslToRgb(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  const [r1, g1, b1] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]
  return { r: Math.round((r1 + m) * 255), g: Math.round((g1 + m) * 255), b: Math.round((b1 + m) * 255) }
}

function groupBars(bars, count) {
  const groups = []
  for (let i = 0; i < count; i++) {
    const lo = Math.floor((i * bars.length) / count)
    const hi = Math.max(lo + 1, Math.floor(((i + 1) * bars.length) / count))
    let sum = 0
    for (let j = lo; j < hi; j++) sum += bars[j]
    groups.push(sum / (hi - lo))
  }
  return groups
}

function handleFrame(bars) {
  for (const [configId, channelIds] of subscribers) {
    const groups = groupBars(bars, channelIds.length)
    const channels = channelIds.map((channelId, i) => {
      const magnitude = groups[i] / 255
      const hue = channelIds.length > 1 ? (280 * i) / (channelIds.length - 1) : 0
      const { r, g, b } = hslToRgb(hue, 1, Math.min(0.5, magnitude * 0.5))
      return { channelId, r, g, b }
    })
    try {
      setEntertainmentChannels(configId, channels)
    } catch {
      subscribers.delete(configId)
      stopCavaProcessIfIdle()
    }
  }
}

function startCavaProcess() {
  if (cavaProcess) return
  ensureCavaConfig()
  const child = spawn('cava', ['-p', CAVA_CONFIG_PATH])
  cavaProcess = child
  child.stdout.on('data', (chunk) => {
    stdoutBuffer += chunk.toString('utf8')
    let newlineIndex
    while ((newlineIndex = stdoutBuffer.indexOf('\n')) !== -1) {
      const line = stdoutBuffer.slice(0, newlineIndex)
      stdoutBuffer = stdoutBuffer.slice(newlineIndex + 1)
      if (!line) continue
      const bars = line
        .split(';')
        .filter(Boolean)
        .map((v) => Number(v))
      if (bars.length > 0) handleFrame(bars)
    }
  })
  child.on('error', (err) => {
    console.error('[desktop-audio-sync] cava failed to start:', err.message)
    if (cavaProcess === child) cavaProcess = null
  })
  child.on('exit', (code) => {
    if (cavaProcess === child) {
      console.error(`[desktop-audio-sync] cava exited unexpectedly (code ${code})`)
      cavaProcess = null
      stdoutBuffer = ''
    }
  })
}

function stopCavaProcessIfIdle() {
  if (subscribers.size === 0 && cavaProcess) {
    cavaProcess.kill()
    cavaProcess = null
  }
}

export function startDesktopAudioSync(configId, channelIds) {
  if (!Array.isArray(channelIds) || channelIds.length === 0) {
    throw new Error('channelIds must be a non-empty array')
  }
  subscribers.set(configId, channelIds)
  startCavaProcess()
}

export function stopDesktopAudioSync(configId) {
  subscribers.delete(configId)
  stopCavaProcessIfIdle()
}

export function listDesktopAudioSyncConfigIds() {
  return [...subscribers.keys()]
}

export function stopAllDesktopAudioSync() {
  subscribers.clear()
  if (cavaProcess) {
    cavaProcess.kill()
    cavaProcess = null
  }
}
