export interface SceneRef {
  name?: string
  group?: string
}

export interface SceneOption {
  id: string
  name: string
}

export function sceneOptionsFor(scenes: Record<string, SceneRef> | undefined): SceneOption[] {
  if (!scenes) return []
  return Object.entries(scenes)
    .map(([id, scene]) => ({ id, name: scene.name ?? `Scene ${id}` }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

export function activeSceneIdFor(
  groupId: string,
  scenes: Record<string, SceneRef> | undefined,
  activeSceneIds: Set<string>,
): string | null {
  if (!scenes) return null
  const match = Object.entries(scenes).find(
    ([sceneId, scene]) => scene.group === groupId && activeSceneIds.has(sceneId),
  )
  return match?.[0] ?? null
}
