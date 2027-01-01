import { useEffect, useState } from 'react'
import { getBridgeConfig } from '../api/hueBridge'
import { BridgeNotRegisteredError, registerLocalBridge, unregisterLocalBridge } from '../api/hueRemote'
import {
  clearBridgeConfig,
  loadBridgeConfig,
  saveBridgeConfig,
  type BridgeConfig,
} from '../lib/storage'

export function useBridgeConfig() {
  const [config, setConfigState] = useState<BridgeConfig | null>(() => loadBridgeConfig())

  const setConfig = (next: BridgeConfig) => {
    saveBridgeConfig(next)
    setConfigState(next)
  }

  const forget = () => {
    const ip = config?.bridgeIp
    clearBridgeConfig()
    setConfigState(null)
    if (ip) void unregisterLocalBridge(ip)
  }

  const bridgeIp = config?.bridgeIp
  const appKey = config?.appKey
  const clientKey = config?.clientKey

  const [registering, setRegistering] = useState(false)

  useEffect(() => {
    if (!bridgeIp) return
    let cancelled = false
    // oxlint-disable-next-line react/set-state-in-effect
    if (appKey) setRegistering(true)
    void (async () => {
      try {
        const { bridgeid } = await getBridgeConfig(bridgeIp)
        if (!cancelled) await registerLocalBridge(bridgeIp, bridgeid, appKey, clientKey)
      } catch (err) {
        if (!cancelled && err instanceof BridgeNotRegisteredError) forget()
      } finally {
        if (!cancelled) setRegistering(false)
      }
    })()
    return () => {
      cancelled = true
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- forget isn't memoized (closes over current config each render); including it would just reconnect this effect on every unrelated render, not add anything real
  }, [bridgeIp, appKey, clientKey])

  return { config, setConfig, forget, registering }
}
