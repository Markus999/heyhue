export const MIN_SCENE_CYCLE_STEPS = 2

export interface SceneCycleExtendedRaw {
  slots: { action?: { recall?: { rid: string; rtype: string } } }[][]
  with_off?: { enabled: boolean }
}

function emptySceneIds(targetCount: number): (string | null)[] {
  return Array.from({ length: Math.max(1, targetCount) }, () => null)
}

export function newSceneCycleStep(targetCount: number): (string | null)[] {
  return emptySceneIds(targetCount)
}

export function sceneIdsToRaw(sceneIdsByStep: (string | null)[][], smartOnOff: boolean): SceneCycleExtendedRaw {
  return {
    slots: sceneIdsByStep.map((step) => step.map((sceneId) => ({ action: { recall: { rid: sceneId ?? '', rtype: 'scene' } } }))),
    with_off: { enabled: smartOnOff },
  }
}

export function rawToSceneIds(raw: SceneCycleExtendedRaw | undefined): (string | null)[][] | null {
  if (!raw?.slots || raw.slots.length === 0) return null
  const steps = raw.slots.map((step) =>
    step.length > 0 ? step.map((entry) => entry.action?.recall?.rid ?? null) : [null],
  )
  return steps.length > 0 ? steps : null
}
