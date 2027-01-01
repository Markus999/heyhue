import { useCallback, useEffect, useState } from 'react'
import { getFullState } from '../api/hueBridge'
import { getRemoteState } from '../api/hueRemote'
import type { BridgeSource } from '../lib/bridgeSource'

interface BridgeStateState {
  data: Record<string, unknown> | null
  error: Error | null
  loading: boolean
}

function fetchFrom(source: BridgeSource): Promise<Record<string, unknown>> {
  return source.kind === 'local' ? getFullState(source.bridgeIp) : getRemoteState()
}

export function useBridgeState(source: BridgeSource | null) {
  const [state, setState] = useState<BridgeStateState>({
    data: null,
    error: null,
    loading: false,
  })
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!source) {
      // oxlint-disable-next-line react/set-state-in-effect -- resetting to empty when there's no bridge is intentional here
      setState({ data: null, error: null, loading: false })
      return
    }

    let cancelled = false
    // oxlint-disable-next-line react/set-state-in-effect -- resetting loading state for the new request is intentional here
    setState((prev) => ({ ...prev, loading: true, error: null }))

    fetchFrom(source)
      .then((data) => {
        if (!cancelled) setState({ data, error: null, loading: false })
      })
      .catch((error: Error) => {
        if (!cancelled) setState({ data: null, error, loading: false })
      })

    return () => {
      cancelled = true
    }
  }, [source, tick])

  const refetch = useCallback(() => setTick((t) => t + 1), [])

  return { ...state, refetch }
}
