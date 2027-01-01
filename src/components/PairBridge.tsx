import { useEffect, useState } from 'react'
import { getKnownBridgeCredential, listKnownBridges, type KnownBridge } from '../api/hueRemote'
import { useBridgeDiscovery } from '../hooks/useBridgeDiscovery'
import { usePairing } from '../hooks/usePairing'
import type { BridgeConfig } from '../lib/storage'

interface PairBridgeProps {
  onPaired: (config: BridgeConfig) => void
}

export function PairBridge({ onPaired }: PairBridgeProps) {
  const [ip, setIp] = useState('')
  const { status, error, result, startPairing, cancelPairing } = usePairing()
  const discovery = useBridgeDiscovery()

  const [knownBridges, setKnownBridges] = useState<KnownBridge[]>([])
  useEffect(() => {
    let cancelled = false
    void listKnownBridges()
      .then((bridges) => {
        if (!cancelled) setKnownBridges(bridges)
      })
      .catch(() => {
      })
    return () => {
      cancelled = true
    }
  }, [])

  const [importState, setImportState] = useState<
    { kind: 'idle' } | { kind: 'importing'; bridgeId: string } | { kind: 'error'; message: string }
  >({ kind: 'idle' })

  const importKnownPairing = async (bridgeId: string) => {
    setImportState({ kind: 'importing', bridgeId })
    try {
      const credential = await getKnownBridgeCredential(bridgeId)
      if (!credential) {
        setImportState({ kind: 'error', message: 'That pairing is no longer available -- press the link button and pair normally instead.' })
        return
      }
      onPaired({ bridgeIp: credential.ip, appKey: credential.appKey, clientKey: credential.clientKey })
    } catch (err) {
      setImportState({ kind: 'error', message: err instanceof Error ? err.message : 'Failed to import the existing pairing.' })
    }
  }

  useEffect(() => {
    if (result) onPaired(result)
  }, [result, onPaired])

  const selectedIp = ip || (discovery.bridges.length === 1 ? discovery.bridges[0].ip : '')

  const isPairing = status === 'waiting-for-button'

  return (
    <div>
      <h2>Pair with your Hue Bridge</h2>

      <div className="discovery-header">
        <span>Bridges on your network</span>
        <button type="button" onClick={discovery.rescan} disabled={discovery.loading}>
          {discovery.loading ? 'Scanning…' : 'Scan again'}
        </button>
      </div>

      {discovery.error && <p role="alert">{discovery.error}</p>}

      {!discovery.loading && !discovery.error && discovery.bridges.length === 0 && (
        <p>
          {discovery.sawAnyResponse === false
            ? 'No response at all from anything on this network -- automatic discovery likely just doesn’t ' +
              "work here right now (some networks don't carry the broadcast it needs; exact cause varies). " +
              'Enter the bridge IP manually below instead -- that works regardless.'
            : 'None found. Enter an IP manually below.'}
        </p>
      )}

      {discovery.bridges.length > 0 && (
        <ul className="discovered-bridges">
          {discovery.bridges.map((bridge) => {
            const known = knownBridges.find((kb) => kb.bridgeId === bridge.id)
            const importingThis = importState.kind === 'importing' && importState.bridgeId === bridge.id
            return (
              <li key={bridge.ip}>
                <button
                  type="button"
                  className={selectedIp === bridge.ip ? 'active' : undefined}
                  onClick={() => setIp(bridge.ip)}
                  disabled={isPairing}
                >
                  <span className="discovered-bridge-name">{bridge.name}</span>
                  <span className="discovered-bridge-ip">{bridge.ip}</span>
                </button>
                {known && (
                  <button
                    type="button"
                    className="discovered-bridge-import"
                    onClick={() => void importKnownPairing(bridge.id)}
                    disabled={isPairing || importState.kind === 'importing'}
                  >
                    {importingThis ? 'Importing…' : 'Already paired elsewhere -- use that pairing'}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {importState.kind === 'error' && <p role="alert">{importState.message}</p>}

      <p>Select a bridge above (or enter its IP), press the link button on top of it, then click Pair.</p>

      <div className="pair-row">
        <input
          type="text"
          name="pair-bridge-ip"
          placeholder="192.168.1.10"
          value={selectedIp}
          onChange={(e) => setIp(e.target.value)}
          disabled={isPairing}
        />
        {isPairing ? (
          <button type="button" onClick={cancelPairing}>
            Cancel
          </button>
        ) : (
          <button type="button" onClick={() => startPairing(selectedIp)} disabled={!selectedIp}>
            Pair
          </button>
        )}
      </div>

      {status === 'waiting-for-button' && <p role="status">Waiting for the link button…</p>}
      {status === 'timed-out' && <p role="alert">{error}</p>}
      {status === 'error' && <p role="alert">{error}</p>}
    </div>
  )
}
