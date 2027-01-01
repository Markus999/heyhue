import { useEffect, useState, type ReactNode } from 'react'
import { SERVER_URL } from '../api/hueRemote'
import { loadPairingToken, savePairingToken } from '../lib/storage'

const STATUS_TIMEOUT_MS = 10_000

interface PairingStatus {
  required: boolean
  authenticated: boolean
}

export function PairingGate({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<PairingStatus | 'checking' | 'unreachable'>('checking')

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const incomingToken = params.get('pair')
    if (incomingToken) {
      savePairingToken(incomingToken)
      params.delete('pair')
      const rest = params.toString()
      window.history.replaceState(null, '', window.location.pathname + (rest ? `?${rest}` : ''))
    }
    const token = incomingToken ?? loadPairingToken()
    let cancelled = false
    fetch(`${SERVER_URL}/pairing/status`, {
      headers: token ? { 'x-heyhue-pairing-token': token } : undefined,
      signal: AbortSignal.timeout(STATUS_TIMEOUT_MS),
    })
      .then((res) => res.json())
      .then((data: PairingStatus) => {
        if (!cancelled) setStatus(data)
      })
      .catch(() => {
        if (!cancelled) setStatus('unreachable')
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (status === 'checking') return <div className="startup-message">Loading HeyHue…</div>
  if (status === 'unreachable') return <>{children}</>
  if (status.required && !status.authenticated) {
    return (
      <div className="pairing-locked">
        <h1>🔒 Pairing required</h1>
        <p>This HeyHue instance requires a pairing link. Ask whoever set it up to share it with you.</p>
      </div>
    )
  }
  return <>{children}</>
}
