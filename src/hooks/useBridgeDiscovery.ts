import { useCallback, useEffect, useState } from 'react'
import { discoverLocalBridges, type DiscoveredBridge } from '../api/discovery'

interface DiscoveryState {
  bridges: DiscoveredBridge[]
  loading: boolean
  error: string | null
  sawAnyResponse: boolean | null
}

export function useBridgeDiscovery() {
  const [state, setState] = useState<DiscoveryState>({
    bridges: [],
    loading: false,
    error: null,
    sawAnyResponse: null,
  })

  const scan = useCallback(() => {
    setState((prev) => ({ ...prev, loading: true, error: null }))
    discoverLocalBridges()
      .then(({ bridges, sawAnyResponse }) => setState({ bridges, loading: false, error: null, sawAnyResponse }))
      .catch((err: Error) => setState({ bridges: [], loading: false, error: err.message, sawAnyResponse: null }))
  }, [])

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- kicking off the initial scan on mount is intentional here
    scan()
  }, [scan])

  return { ...state, rescan: scan }
}
