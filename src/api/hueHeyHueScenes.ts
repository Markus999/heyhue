import { SERVER_URL } from './hueRemote'
import { bumpReleaseEpoch } from '../lib/releaseLights'

export interface HeyHueScene {
  id: string
  name: string
  content: Record<string, unknown>
  createdAt: number
  updatedAt: number
}

export async function listHeyHueScenes(): Promise<HeyHueScene[]> {
  const res = await fetch(`${SERVER_URL}/heyhue-scenes`)
  if (!res.ok) return []
  return (await res.json()) as HeyHueScene[]
}

export async function createHeyHueScene(name: string, content: Record<string, unknown> = {}): Promise<HeyHueScene> {
  const res = await fetch(`${SERVER_URL}/heyhue-scenes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, content }),
  })
  if (!res.ok) throw new Error('Failed to create scene')
  return (await res.json()) as HeyHueScene
}

export async function updateHeyHueScene(
  id: string,
  input: { name?: string; content?: Record<string, unknown> },
): Promise<HeyHueScene> {
  const res = await fetch(`${SERVER_URL}/heyhue-scenes/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!res.ok) throw new Error('Failed to save scene')
  return (await res.json()) as HeyHueScene
}

export async function deleteHeyHueScene(id: string): Promise<void> {
  await fetch(`${SERVER_URL}/heyhue-scenes/${id}`, { method: 'DELETE' })
}

export interface SceneOverrides {
  [lightId: string]: { color: { r: number; g: number; b: number }; brightness: number }
}

export async function getSceneOverride(sceneId: string, roomId: string): Promise<SceneOverrides> {
  const res = await fetch(`${SERVER_URL}/heyhue-scenes/${sceneId}/overrides/${roomId}`)
  if (!res.ok) return {}
  const { overrides } = (await res.json()) as { overrides: SceneOverrides }
  return overrides
}

export async function setSceneOverride(sceneId: string, roomId: string, overrides: SceneOverrides): Promise<void> {
  const res = await fetch(`${SERVER_URL}/heyhue-scenes/${sceneId}/overrides/${roomId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ overrides }),
  })
  if (!res.ok) throw new Error('Failed to save override')
}

export async function deleteSceneOverride(sceneId: string, roomId: string): Promise<void> {
  await fetch(`${SERVER_URL}/heyhue-scenes/${sceneId}/overrides/${roomId}`, { method: 'DELETE' })
}

export async function activateHeyHueScene(sceneId: string, roomId: string, bridgeId: string, targetType: 'room' | 'zone' = 'room'): Promise<void> {
  try {
    await startHeyHueSceneTicker(sceneId, roomId, bridgeId, targetType)
  } finally {
    bumpReleaseEpoch()
  }
}

async function startHeyHueSceneTicker(sceneId: string, roomId: string, bridgeId: string, targetType: 'room' | 'zone'): Promise<void> {
  const res = await fetch(`${SERVER_URL}/heyhue-scenes/${sceneId}/activate/${roomId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ bridgeId, targetType }),
  })
  if (!res.ok) throw new Error('Failed to activate scene')
  const result = (await res.json()) as { ok: boolean; error?: string }
  if (!result.ok) throw new Error(result.error ?? 'Failed to start streaming')
}

export async function deactivateHeyHueScene(sceneId: string, roomId: string): Promise<void> {
  const res = await fetch(`${SERVER_URL}/heyhue-scenes/${sceneId}/deactivate/${roomId}`, { method: 'POST' })
  if (!res.ok) throw new Error('Failed to stop scene')
}

export interface ActiveHeyHueSceneForRoom {
  sceneId: string | null
  mode: 'ticking' | 'oneShot' | null
  appliedAt: number | null
}

const NO_ACTIVE_HEYHUE_SCENE: ActiveHeyHueSceneForRoom = { sceneId: null, mode: null, appliedAt: null }

export async function getActiveHeyHueSceneForRoom(roomId: string): Promise<ActiveHeyHueSceneForRoom> {
  const res = await fetch(`${SERVER_URL}/heyhue-scenes/active-for-room/${roomId}`)
  if (!res.ok) return NO_ACTIVE_HEYHUE_SCENE
  const body = (await res.json()) as Partial<ActiveHeyHueSceneForRoom>
  return {
    sceneId: body.sceneId ?? null,
    mode: body.mode === 'ticking' || body.mode === 'oneShot' ? body.mode : body.sceneId ? 'ticking' : null,
    appliedAt: typeof body.appliedAt === 'number' ? body.appliedAt : null,
  }
}

export async function recordOneShotHeyHueScene(sceneId: string, roomId: string): Promise<void> {
  const res = await fetch(`${SERVER_URL}/heyhue-scenes/${sceneId}/applied/${roomId}`, { method: 'POST' })
  if (!res.ok) throw new Error('Failed to record the applied scene')
}

export async function isHeyHueSceneActive(sceneId: string, roomId: string): Promise<boolean> {
  const res = await fetch(`${SERVER_URL}/heyhue-scenes/${sceneId}/active/${roomId}`)
  if (!res.ok) return false
  const { active } = (await res.json()) as { active: boolean }
  return active
}

export async function getActiveTargetsForHeyHueScene(sceneId: string): Promise<{ targetId: string; targetType: 'room' | 'zone' }[]> {
  const res = await fetch(`${SERVER_URL}/heyhue-scenes/${sceneId}/active-targets`)
  if (!res.ok) return []
  const { targets } = (await res.json()) as { targets: { targetId: string; targetType: 'room' | 'zone' }[] }
  return targets
}

export async function getAllActiveHeyHueScenes(): Promise<Map<string, string>> {
  const res = await fetch(`${SERVER_URL}/heyhue-scenes/active-all`)
  if (!res.ok) return new Map()
  const { active } = (await res.json()) as { active: { sceneId: string; targetId: string }[] }
  return new Map(active.map(({ targetId, sceneId }) => [targetId, sceneId]))
}

export async function getHeyHueDriversStrict(): Promise<{ active: Map<string, string>; oneShotTargetIds: string[] }> {
  const res = await fetch(`${SERVER_URL}/heyhue-scenes/active-all`)
  if (!res.ok) throw new Error(`Couldn't read which HeyHue scenes are running (HTTP ${res.status})`)
  const { active, oneShotTargetIds } = (await res.json()) as {
    active: { sceneId: string; targetId: string }[]
    oneShotTargetIds?: string[]
  }
  return { active: new Map(active.map(({ targetId, sceneId }) => [targetId, sceneId])), oneShotTargetIds: oneShotTargetIds ?? [] }
}

export async function clearOneShotHeyHueScenes(targetIds: string[]): Promise<void> {
  const res = await fetch(`${SERVER_URL}/heyhue-scenes/clear-one-shot`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetIds }),
  })
  if (!res.ok) throw new Error(`Couldn't clear the last-applied scene record (HTTP ${res.status})`)
}
