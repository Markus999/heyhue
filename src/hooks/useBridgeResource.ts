import { useCallback, useEffect, useState } from 'react'
import type { BridgeSource } from '../lib/bridgeSource'

interface BridgeResourceState<T> {
  data: T | null
  error: Error | null
  loading: boolean
}

export function useBridgeResource<T>(source: BridgeSource, fetcher: (source: BridgeSource) => Promise<T>) {
  const [state, setState] = useState<BridgeResourceState<T>>({
    data: null,
    error: null,
    loading: false,
  })
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let cancelled = false
    // oxlint-disable-next-line react/set-state-in-effect -- resetting loading state for the new request is intentional here
    setState((prev) => ({ ...prev, loading: true, error: null }))

    fetcher(source)
      .then((data) => {
        if (!cancelled) setState({ data, error: null, loading: false })
      })
      .catch((error: Error) => {
        if (!cancelled) setState({ data: null, error, loading: false })
      })

    return () => {
      cancelled = true
    }
  }, [source, tick, fetcher])

  const refetch = useCallback(() => setTick((t) => t + 1), [])

  return { ...state, refetch }
}
