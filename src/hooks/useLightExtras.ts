import { useCallback, useEffect, useRef, useState } from 'react'
import { getV2Resource, type BridgeSource } from '../lib/bridgeSource'

export interface GradientPoint {
  color: { xy: { x: number; y: number } }
}

export interface GradientInfo {
  pointsCapable: number
  modeValues: string[]
  points: GradientPoint[]
  mode: string
}

export interface PowerupInfo {
  preset: 'safety' | 'powerfail' | 'last_on_state' | 'custom' | string
}

export interface LightExtras {
  v2Id: string
  gradient?: GradientInfo
  function?: string
  powerup?: PowerupInfo
}

interface V2LightRaw {
  id: string
  id_v1?: string
  metadata?: { function?: string }
  powerup?: { preset?: string }
  gradient?: {
    points?: GradientPoint[]
    mode?: string
    points_capable?: number
    mode_values?: string[]
  }
}

export function useLightExtras(source: BridgeSource, enabled: boolean, ids: string[]) {
  const [byV1Id, setByV1Id] = useState<Record<string, LightExtras>>({})
  const mountedRef = useRef(true)
  const attemptedIdsRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const refetch = useCallback(async () => {
    if (!enabled) return
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 1500))
      if (!mountedRef.current) return
      try {
        const raw = await getV2Resource(source, 'light')
        if (!mountedRef.current) return
        const map: Record<string, LightExtras> = {}
        for (const light of raw as V2LightRaw[]) {
          if (!light.id_v1) continue
          const v1Id = light.id_v1.replace('/lights/', '')
          map[v1Id] = {
            v2Id: light.id,
            function: light.metadata?.function,
            powerup: light.powerup?.preset ? { preset: light.powerup.preset } : undefined,
            gradient: light.gradient
              ? {
                  pointsCapable: light.gradient.points_capable ?? 5,
                  modeValues: light.gradient.mode_values ?? ['interpolated_palette'],
                  points: light.gradient.points ?? [],
                  mode: light.gradient.mode ?? 'interpolated_palette',
                }
              : undefined,
          }
        }
        setByV1Id(map)
        return
      } catch {
      }
    }
  }, [source, enabled])

  useEffect(() => {
    if (!enabled) {
      // oxlint-disable-next-line react/set-state-in-effect -- resetting when this view no longer needs this data is intentional here
      setByV1Id({})
      attemptedIdsRef.current = new Set()
    }
  }, [enabled])

  useEffect(() => {
    if (!enabled) return
    const missing = ids.filter((id) => !attemptedIdsRef.current.has(id))
    if (missing.length === 0) return
    for (const id of missing) attemptedIdsRef.current.add(id)
    void refetch()
  }, [ids, enabled, refetch])

  return { extras: byV1Id, refetch }
}
