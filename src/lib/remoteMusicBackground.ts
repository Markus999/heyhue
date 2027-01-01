import { SERVER_URL } from '../api/hueRemote'
import { withPairingToken } from './pairingAuth'
import type { MusicBackgroundUpdate } from '../api/musicBackgroundStream'
import type { LightPreviewUpdate } from './musicSyncEngine'

type MusicBackgroundListener = (update: MusicBackgroundUpdate) => void
const musicBackgroundListeners = new Set<MusicBackgroundListener>()
let musicBackgroundSource: EventSource | null = null

function ensureMusicBackgroundConnected() {
  if (musicBackgroundSource) return
  musicBackgroundSource = new EventSource(withPairingToken(`${SERVER_URL}/local/music-background-stream`))
  musicBackgroundSource.onmessage = (e) => {
    try {
      const update = JSON.parse(e.data) as MusicBackgroundUpdate
      musicBackgroundListeners.forEach((l) => l(update))
    } catch {
    }
  }
}

export function subscribeRemoteMusicBackground(listener: MusicBackgroundListener): () => void {
  ensureMusicBackgroundConnected()
  musicBackgroundListeners.add(listener)
  return () => musicBackgroundListeners.delete(listener)
}

type LightPreviewListener = (updates: LightPreviewUpdate[]) => void
const lightPreviewListeners = new Set<LightPreviewListener>()
let lightPreviewSource: EventSource | null = null

function ensureLightPreviewConnected() {
  if (lightPreviewSource) return
  lightPreviewSource = new EventSource(withPairingToken(`${SERVER_URL}/local/entertainment-preview-stream`))
  lightPreviewSource.onmessage = (e) => {
    try {
      const data = JSON.parse(e.data) as { updates: LightPreviewUpdate[] }
      lightPreviewListeners.forEach((l) => l(data.updates))
    } catch {
    }
  }
}

export function subscribeRemoteLightPreview(listener: LightPreviewListener): () => void {
  ensureLightPreviewConnected()
  lightPreviewListeners.add(listener)
  return () => lightPreviewListeners.delete(listener)
}
