import { useCallback, useEffect, useRef, useState } from 'react'
import { getV2Resource, type BridgeSource } from '../lib/bridgeSource'

interface V2SceneRaw {
  id_v1?: string
  status?: { active?: string }
}

export function useActiveGroupScenes(
  source: BridgeSource,
  enabled: boolean,
): { activeIds: Set<string>; refetch: () => Promise<void> } {
  const [activeIds, setActiveIds] = useState<Set<string>>(new Set())
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const refetch = useCallback(async () => {
    if (!enabled) return
    try {
      const raw = await getV2Resource(source, 'scene')
      if (!mountedRef.current) return
      const next = new Set<string>()
      for (const scene of raw as V2SceneRaw[]) {
        if (!scene.id_v1 || !scene.status?.active || scene.status.active === 'inactive') continue
        next.add(scene.id_v1.replace('/scenes/', ''))
      }
      setActiveIds(next)
    } catch {
    }
  }, [source, enabled])

  useEffect(() => {
    if (!enabled) {
      // oxlint-disable-next-line react/set-state-in-effect -- resetting when this view no longer needs this data is intentional here
      setActiveIds(new Set())
      return
    }
    void refetch()
  }, [enabled, refetch])

  return { activeIds, refetch }
}
