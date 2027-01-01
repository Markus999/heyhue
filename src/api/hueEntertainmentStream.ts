import { bumpReleaseEpoch } from '../lib/releaseLights'
import { SERVER_URL } from './hueRemote'
import type { MusicBackgroundUpdate } from './musicBackgroundStream'

export async function startEntertainmentStream(
  ip: string,
  configId: string,
  lightIds: string[],
): Promise<string> {
  try {
    const res = await fetch(`${SERVER_URL}/entertainment/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ip, configId, lightIds }),
    })
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Failed to start streaming (HTTP ${res.status})`)
    return ((await res.json()) as { generation: string }).generation
  } finally {
    bumpReleaseEpoch()
  }
}

export async function claimEntertainmentStream(configId: string): Promise<string | null> {
  const res = await fetch(`${SERVER_URL}/entertainment/claim`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ configId }),
  })
  if (!res.ok) return null
  return ((await res.json()) as { generation: string | null }).generation
}

export async function stopEntertainmentStream(configId: string): Promise<void> {
  await fetch(`${SERVER_URL}/entertainment/stop`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ configId }),
  })
}

export async function pauseEntertainmentStream(configId: string): Promise<void> {
  await fetch(`${SERVER_URL}/entertainment/pause`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ configId }),
  })
}

export async function resumeEntertainmentStream(configId: string): Promise<void> {
  await fetch(`${SERVER_URL}/entertainment/resume`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ configId }),
  })
}

export interface EntertainmentChannelColor {
  channelId: number
  r: number
  g: number
  b: number
}

export interface EntertainmentLightPreview {
  lightId: string
  x: number
  y: number
  brightness: number
}

export class EntertainmentSetError extends Error {
  readonly reason: string | null
  constructor(message: string, reason: string | null) {
    super(message)
    this.name = 'EntertainmentSetError'
    this.reason = reason
  }
}

export async function setEntertainmentChannels(
  configId: string,
  channels: EntertainmentChannelColor[],
  generation?: string,
  lightUpdates?: EntertainmentLightPreview[],
  musicBackground?: MusicBackgroundUpdate,
  releaseChannelIds?: number[],
): Promise<void> {
  const res = await fetch(`${SERVER_URL}/entertainment/set`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ configId, channels, generation, lightUpdates, musicBackground, releaseChannelIds }),
  })
  if (!res.ok) {
    const payload = (await res.json().catch(() => null)) as { error?: string; reason?: string } | null
    throw new EntertainmentSetError(
      payload?.error ?? `Failed to set channel colors (HTTP ${res.status})`,
      typeof payload?.reason === 'string' ? payload.reason : null,
    )
  }
}

export async function getEntertainmentStreamStatus(configId: string): Promise<boolean> {
  const sessions = await getEntertainmentSessions()
  return sessions.some((s) => s.configId === configId)
}

export interface EntertainmentSessionDebug {
  configId: string
  ip: string
  channels: { channelId: number; r: number; g: number; b: number }[]
  lastSentAt: number | null
  lastError: string | null
  paused: boolean
}

export async function getEntertainmentSessions(): Promise<EntertainmentSessionDebug[]> {
  const res = await fetch(`${SERVER_URL}/entertainment/sessions`)
  if (!res.ok) return []
  return (await res.json()) as EntertainmentSessionDebug[]
}

export type StopBehavior =
  | { kind: 'none' }
  | { kind: 'off' }
  | { kind: 'bright' }
  | { kind: 'dimmed' }
  | { kind: 'nightlight' }
  | { kind: 'scene'; sceneId: string }
  | { kind: 'last-powerup' }

export async function getStopBehavior(configId: string): Promise<StopBehavior | null> {
  const res = await fetch(`${SERVER_URL}/entertainment/stop-behavior?configId=${encodeURIComponent(configId)}`)
  if (!res.ok) return null
  return (await res.json()) as StopBehavior | null
}

export async function setStopBehavior(configId: string, behavior: StopBehavior): Promise<void> {
  const res = await fetch(`${SERVER_URL}/entertainment/stop-behavior`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ configId, behavior }),
  })
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Failed to save (HTTP ${res.status})`)
}

export async function deleteStopBehavior(configId: string): Promise<void> {
  await fetch(`${SERVER_URL}/entertainment/stop-behavior?configId=${encodeURIComponent(configId)}`, { method: 'DELETE' })
}

export async function startDesktopAudioSync(configId: string, channelIds: number[]): Promise<void> {
  const res = await fetch(`${SERVER_URL}/entertainment/${encodeURIComponent(configId)}/desktop-audio/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ channelIds }),
  })
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Failed to start desktop audio sync (HTTP ${res.status})`)
}

export async function stopDesktopAudioSync(configId: string): Promise<void> {
  await fetch(`${SERVER_URL}/entertainment/${encodeURIComponent(configId)}/desktop-audio/stop`, { method: 'POST' })
}

export async function isDesktopAudioSyncRunning(configId: string): Promise<boolean> {
  const res = await fetch(`${SERVER_URL}/entertainment/desktop-audio/running`)
  if (!res.ok) return false
  const running = (await res.json()) as string[]
  return running.includes(configId)
}
