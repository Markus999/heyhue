import { useCallback, useEffect, useRef, useState } from 'react'
import {
  BridgeUnreachableError,
  LinkButtonNotPressedError,
  pairBridge,
} from '../api/hueBridge'
import type { BridgeConfig } from '../lib/storage'

export type PairingStatus =
  | 'idle'
  | 'waiting-for-button'
  | 'success'
  | 'error'
  | 'timed-out'

interface PairingState {
  status: PairingStatus
  error: string | null
  result: BridgeConfig | null
}

const POLL_INTERVAL_MS = 1500
const TIMEOUT_MS = 30_000

function sanitizeBridgeIp(raw: string): string {
  return raw.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '')
}

export function usePairing() {
  const [state, setState] = useState<PairingState>({
    status: 'idle',
    error: null,
    result: null,
  })
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const deadlineRef = useRef<number>(0)

  const stop = useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
  }, [])

  useEffect(() => stop, [stop])

  const attempt = useCallback(
    async (bridgeIp: string) => {
      try {
        const success = await pairBridge(bridgeIp)
        stop()
        const config: BridgeConfig = {
          bridgeIp,
          appKey: success.username,
          clientKey: success.clientkey,
        }
        setState({ status: 'success', error: null, result: config })
      } catch (err) {
        if (err instanceof LinkButtonNotPressedError) {
          if (Date.now() >= deadlineRef.current) {
            stop()
            setState({
              status: 'timed-out',
              error: 'Timed out waiting for the link button to be pressed.',
              result: null,
            })
          } else {
            setState((prev) => ({ ...prev, status: 'waiting-for-button', error: null }))
          }
          return
        }

        stop()
        const message =
          err instanceof BridgeUnreachableError
            ? `${err.message}. If you haven't already, open https://${bridgeIp} in a new tab, accept the certificate warning, then try again.`
            : err instanceof Error
              ? err.message
              : 'Pairing failed.'
        setState({ status: 'error', error: message, result: null })
      }
    },
    [stop],
  )

  const startPairing = useCallback(
    (rawBridgeIp: string) => {
      const bridgeIp = sanitizeBridgeIp(rawBridgeIp)
      stop()
      deadlineRef.current = Date.now() + TIMEOUT_MS
      setState({ status: 'waiting-for-button', error: null, result: null })
      void attempt(bridgeIp)
      timerRef.current = setInterval(() => void attempt(bridgeIp), POLL_INTERVAL_MS)
    },
    [attempt, stop],
  )

  const cancelPairing = useCallback(() => {
    stop()
    setState({ status: 'idle', error: null, result: null })
  }, [stop])

  return { ...state, startPairing, cancelPairing }
}
