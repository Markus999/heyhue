import { useCallback, useEffect, useRef, useState } from 'react'
import { getV2Resource, type BridgeSource } from '../lib/bridgeSource'

interface V2DeviceRaw {
  id: string
  id_v1?: string
}

export function useDeviceIds(
  source: BridgeSource,
  enabled: boolean,
  resourceType: 'lights' | 'sensors',
  ids: string[],
) {
  const [deviceIds, setDeviceIds] = useState<Record<string, string>>({})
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
    try {
      const raw = await getV2Resource(source, 'device')
      if (!mountedRef.current) return
      const prefix = `/${resourceType}/`
      const map: Record<string, string> = {}
      for (const device of raw as V2DeviceRaw[]) {
        if (!device.id_v1?.startsWith(prefix)) continue
        map[device.id_v1.slice(prefix.length)] = device.id
      }
      setDeviceIds(map)
    } catch {
    }
  }, [source, enabled, resourceType])

  useEffect(() => {
    if (!enabled) {
      // oxlint-disable-next-line react/set-state-in-effect -- resetting when this view no longer needs this data is intentional here
      setDeviceIds({})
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

  return { deviceIds, refetch }
}
