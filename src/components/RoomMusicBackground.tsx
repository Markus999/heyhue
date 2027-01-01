import { useEffect, useRef, useState } from 'react'
import { musicSyncEngine, type BandEnvelopeUpdate, type LightPreviewUpdate, type MusicSyncEngineState } from '../lib/musicSyncEngine'
import { drawFrequencyBars } from '../lib/musicVisualizerCanvas'
import { drawLightTerrain, drawPlacementSwatches, FLOOR, FLOOR_CSS, lerp, type TerrainPoint } from '../lib/musicTerrainCanvas'
import { drawWaveRipple } from '../lib/musicRippleCanvas'
import { xyToRgb } from '../lib/sceneColor'
import type { RoomBackgroundMode } from '../lib/storage'
import { subscribeRemoteLightPreview, subscribeRemoteMusicBackground } from '../lib/remoteMusicBackground'

const REMOTE_STALE_MS = 2500

interface RoomMusicBackgroundProps {
  mode: RoomBackgroundMode
  terrainTargets: { lightId: string; x: number; z: number }[]
}

export function RoomMusicBackground({ mode, terrainTargets }: RoomMusicBackgroundProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const terrainTargetsRef = useRef(terrainTargets)
  useEffect(() => {
    terrainTargetsRef.current = terrainTargets
  })

  const [engineState, setEngineState] = useState<MusicSyncEngineState | null>(() =>
    mode === 'default' ? null : musicSyncEngine.getState(),
  )
  useEffect(() => {
    if (mode === 'default') return undefined
    return musicSyncEngine.subscribe(setEngineState)
  }, [mode])

  const lastRemoteMusicBackgroundAtRef = useRef(0)
  const lastRemoteLightPreviewAtRef = useRef(0)
  const [remoteMusicBackgroundLive, setRemoteMusicBackgroundLive] = useState(false)
  const [remoteLightPreviewLive, setRemoteLightPreviewLive] = useState(false)

  useEffect(() => {
    if (mode === 'default') return undefined
    const unsubscribeMusicBackground = subscribeRemoteMusicBackground(() => {
      lastRemoteMusicBackgroundAtRef.current = performance.now()
    })
    const unsubscribeLightPreview = subscribeRemoteLightPreview(() => {
      lastRemoteLightPreviewAtRef.current = performance.now()
    })
    const staleCheck = window.setInterval(() => {
      const now = performance.now()
      setRemoteMusicBackgroundLive(now - lastRemoteMusicBackgroundAtRef.current < REMOTE_STALE_MS)
      setRemoteLightPreviewLive(now - lastRemoteLightPreviewAtRef.current < REMOTE_STALE_MS)
    }, 1000)
    return () => {
      unsubscribeMusicBackground()
      unsubscribeLightPreview()
      window.clearInterval(staleCheck)
    }
  }, [mode])

  const useRemote = !isModeAvailable(mode, engineState) && isModeRemotelyAvailable(mode, remoteMusicBackgroundLive, remoteLightPreviewLive)
  const effectiveMode = isModeAvailable(mode, engineState) || useRemote ? mode : 'default'

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return

    if (effectiveMode === 'spectrum') {
      if (useRemote) {
        return subscribeRemoteMusicBackground((update) => {
          if (!update.frame) return
          drawFrequencyBars(ctx, new Uint8Array(update.frame.data), update.frame.nyquist, canvas.width, canvas.height)
        })
      }
      return musicSyncEngine.onFrame((data, nyquist) => {
        drawFrequencyBars(ctx, data, nyquist, canvas.width, canvas.height)
      })
    }

    if (effectiveMode === 'terrain' || effectiveMode === 'placement') {
      const draw = effectiveMode === 'terrain' ? drawLightTerrain : drawPlacementSwatches
      const drawFromUpdates = (updates: LightPreviewUpdate[]) => {
        const colorByLightId = new Map(updates.map((u) => [u.lightId, u]))
        const points: TerrainPoint[] = []
        for (const target of terrainTargetsRef.current) {
          const u = colorByLightId.get(target.lightId)
          if (!u) continue
          const scale = Math.max(0, Math.min(1, u.brightness / 100))
          const [r, g, b] = xyToRgb(u.x, u.y).map((c) => c * scale) as [number, number, number]
          points.push({ x: target.x, z: target.z, r, g, b, brightness: Math.max(r, g, b) / 255 })
        }
        draw(ctx, points, canvas.width, canvas.height)
      }
      if (useRemote) return subscribeRemoteLightPreview(drawFromUpdates)
      return musicSyncEngine.onLightPreview(drawFromUpdates)
    }

    if (effectiveMode === 'wave') {
      if (useRemote) {
        return subscribeRemoteMusicBackground((update) => {
          if (!update.ripple) return
          const realPoints = terrainTargetsRef.current.map((t) => ({ x: t.x, z: t.z }))
          drawWaveRipple(ctx, update.ripple, realPoints, canvas.width, canvas.height, true)
        })
      }
      return musicSyncEngine.onRipple((points) => {
        const realPoints = terrainTargetsRef.current.map((t) => ({ x: t.x, z: t.z }))
        drawWaveRipple(ctx, points, realPoints, canvas.width, canvas.height, true)
      })
    }

    if (effectiveMode === 'meter') {
      if (useRemote) {
        return subscribeRemoteMusicBackground((update) => {
          if (!update.bands) return
          drawOutputMeterBarsFromSwatches(ctx, update.bands, canvas.width, canvas.height)
        })
      }
      let latest: BandEnvelopeUpdate[] = []
      const draw = () => drawOutputMeterBars(ctx, latest, canvas.width, canvas.height)
      draw()
      return musicSyncEngine.onBandEnvelope((updates) => {
        latest = updates
        draw()
      })
    }

    if (effectiveMode === 'lights') {
      if (useRemote) {
        return subscribeRemoteMusicBackground((update) => {
          if (!update.bands) return
          drawColorMosaic(ctx, update.bands, canvas.width, canvas.height)
        })
      }
      let latest: BandEnvelopeUpdate[] = []
      const draw = () => {
        const swatches = latest.map((b) => {
          const color = musicSyncEngine.getResolvedBandColor(b.designId, b.bandId) ?? { r: 160, g: 160, b: 160 }
          return { ...color, modified: Math.max(0, Math.min(1, b.modified)) }
        })
        drawColorMosaic(ctx, swatches, canvas.width, canvas.height)
      }
      draw()
      return musicSyncEngine.onBandEnvelope((updates) => {
        latest = updates
        draw()
      })
    }

    return undefined
  }, [effectiveMode, useRemote])

  if (effectiveMode === 'default') return null
  return <canvas ref={canvasRef} width={360} height={200} className="room-music-bg-canvas" />
}

function drawOutputMeterBars(ctx: CanvasRenderingContext2D, bands: BandEnvelopeUpdate[], width: number, height: number) {
  const swatches = bands.map((b) => ({
    ...(musicSyncEngine.getResolvedBandColor(b.designId, b.bandId) ?? { r: 160, g: 160, b: 160 }),
    modified: b.modified,
  }))
  drawOutputMeterBarsFromSwatches(ctx, swatches, width, height)
}

function drawOutputMeterBarsFromSwatches(
  ctx: CanvasRenderingContext2D,
  bands: { r: number; g: number; b: number; modified: number }[],
  width: number,
  height: number,
) {
  ctx.clearRect(0, 0, width, height)
  ctx.fillStyle = FLOOR_CSS
  ctx.fillRect(0, 0, width, height)
  if (bands.length === 0) return
  const gap = 4
  const barWidth = (width - gap * (bands.length + 1)) / bands.length
  bands.forEach((b, i) => {
    const barHeight = Math.max(0, Math.min(1, b.modified)) * height
    const x = gap + i * (barWidth + gap)
    ctx.fillStyle = `rgb(${b.r}, ${b.g}, ${b.b})`
    ctx.fillRect(x, height - barHeight, barWidth, barHeight)
  })
}

function drawColorMosaic(ctx: CanvasRenderingContext2D, swatches: { r: number; g: number; b: number; modified: number }[], width: number, height: number) {
  ctx.clearRect(0, 0, width, height)
  ctx.fillStyle = FLOOR_CSS
  ctx.fillRect(0, 0, width, height)
  if (swatches.length === 0) return
  const baseCols = Math.max(1, Math.sqrt(swatches.length * (width / height)))
  const cols = Math.max(1, Math.round(baseCols * 2))
  const cellSize = width / cols
  const rows = Math.max(1, Math.round(height / cellSize))
  const cellWidth = width / cols
  const cellHeight = height / rows
  const gap = Math.min(cellWidth, cellHeight) * 0.18
  for (let i = 0; i < cols * rows; i++) {
    const swatch = swatches[i % swatches.length]
    const col = i % cols
    const row = Math.floor(i / cols)
    const t = swatch.modified
    const r = Math.round(lerp(FLOOR.r, swatch.r, t))
    const g = Math.round(lerp(FLOOR.g, swatch.g, t))
    const b = Math.round(lerp(FLOOR.b, swatch.b, t))
    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`
    ctx.fillRect(col * cellWidth + gap / 2, row * cellHeight + gap / 2, cellWidth - gap, cellHeight - gap)
  }
}

function isModeAvailable(mode: RoomBackgroundMode, state: MusicSyncEngineState | null): boolean {
  if (!state) return mode === 'default'
  switch (mode) {
    case 'default':
      return true
    case 'spectrum':
      return state.capturing
    case 'meter':
    case 'lights':
    case 'wave':
      return state.capturing && state.activeDesignIds.length > 0
    case 'terrain':
    case 'placement':
      return state.driveLights
  }
}

function isModeRemotelyAvailable(mode: RoomBackgroundMode, remoteMusicBackgroundLive: boolean, remoteLightPreviewLive: boolean): boolean {
  switch (mode) {
    case 'default':
      return false
    case 'spectrum':
    case 'meter':
    case 'lights':
    case 'wave':
      return remoteMusicBackgroundLive
    case 'terrain':
    case 'placement':
      return remoteLightPreviewLive
  }
}
