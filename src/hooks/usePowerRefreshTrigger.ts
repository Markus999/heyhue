import { useCallback, useEffect, useRef } from 'react'
import type { BridgeSource } from '../lib/bridgeSource'
import { useEventStream } from './useEventStream'

export const LIGHT_EVENT_DEBOUNCE_MS = 1500

export const MISSED_EVENT_POLL_MS = 300_000

interface V2EventEnvelope {
  data?: { type?: string }[]
}

export function touchesLightPower(raw: string): boolean {
  try {
    const envelopes = JSON.parse(raw) as V2EventEnvelope[]
    return envelopes.some((envelope) =>
      envelope.data?.some((item) => item.type === 'light' || item.type === 'grouped_light'),
    )
  } catch {
    return false
  }
}

export function touchesZigbeeConnectivity(raw: string): boolean {
  try {
    const envelopes = JSON.parse(raw) as V2EventEnvelope[]
    return envelopes.some((envelope) => envelope.data?.some((item) => item.type === 'zigbee_connectivity'))
  } catch {
    return false
  }
}

export function touchesEntertainmentConfiguration(raw: string): boolean {
  try {
    const envelopes = JSON.parse(raw) as V2EventEnvelope[]
    return envelopes.some((envelope) => envelope.data?.some((item) => item.type === 'entertainment_configuration'))
  } catch {
    return false
  }
}

export function usePowerRefreshTrigger(source: BridgeSource | null, refetch: () => void) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const refetchRef = useRef(refetch)
  useEffect(() => {
    refetchRef.current = refetch
  }, [refetch])

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])

  const handleMessage = useCallback((raw: string) => {
    if (!touchesLightPower(raw)) return
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => refetchRef.current(), LIGHT_EVENT_DEBOUNCE_MS)
  }, [])

  const eventStream = useEventStream(source, handleMessage)

  useEffect(() => {
    if (!eventStream.connected || eventStream.unsupported) return
    const interval = setInterval(() => refetchRef.current(), MISSED_EVENT_POLL_MS)
    return () => clearInterval(interval)
  }, [eventStream.connected, eventStream.unsupported])

  return eventStream
}
