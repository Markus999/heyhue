import { SERVER_URL } from './hueRemote'

export interface SceneFamily {
  id: string
  name: string
  memberSceneIds: string[]
}

export async function listSceneFamilies(): Promise<SceneFamily[]> {
  const res = await fetch(`${SERVER_URL}/scene-families`)
  if (!res.ok) return []
  return (await res.json()) as SceneFamily[]
}

export async function reconcileSceneFamilies(scenes: { id: string; name: string }[]): Promise<SceneFamily[]> {
  const res = await fetch(`${SERVER_URL}/scene-families/reconcile`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scenes }),
  })
  if (!res.ok) return []
  return (await res.json()) as SceneFamily[]
}
