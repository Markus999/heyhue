import { useEffect, useRef, useState } from 'react'
import { getV2Resource, type BridgeSource } from '../lib/bridgeSource'
import { sceneLightStatesFromV2Actions, swatchColorForScene, type V2SceneAction } from '../lib/sceneColor'

export type SceneSwatch =
  | { status: 'loading' }
  | { status: 'ready'; color: string | null }
  | { status: 'error' }

interface V2SceneRaw {
  id_v1?: string
  actions?: V2SceneAction[]
}

export function useSceneSwatches(
  ids: string[],
  source: BridgeSource,
  enabled: boolean,
): Record<string, SceneSwatch> {
  const [swatches, setSwatches] = useState<Record<string, SceneSwatch>>({})
  const knownIdsRef = useRef<Set<string>>(new Set())
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    if (!enabled) return
    const missing = ids.filter((id) => !knownIdsRef.current.has(id))
    if (missing.length === 0) return
    for (const id of missing) knownIdsRef.current.add(id)

    setSwatches((prev) => {
      const next = { ...prev }
      for (const id of missing) next[id] = { status: 'loading' }
      return next
    })

    getV2Resource(source, 'scene')
      .then((raw) => {
        if (!mountedRef.current) return
        const found = new Set<string>()
        const next: Record<string, SceneSwatch> = {}
        for (const scene of raw as V2SceneRaw[]) {
          if (!scene.id_v1) continue
          const v1Id = scene.id_v1.replace('/scenes/', '')
          found.add(v1Id)
          const lightStates = sceneLightStatesFromV2Actions(scene.actions ?? [])
          next[v1Id] = { status: 'ready', color: swatchColorForScene(lightStates) }
        }
        for (const id of missing) if (!found.has(id)) next[id] = { status: 'ready', color: null }
        setSwatches((prev) => ({ ...prev, ...next }))
      })
      .catch(() => {
        if (!mountedRef.current) return
        setSwatches((prev) => {
          const next = { ...prev }
          for (const id of missing) next[id] = { status: 'error' }
          return next
        })
      })
  }, [ids, source, enabled])

  return swatches
}
