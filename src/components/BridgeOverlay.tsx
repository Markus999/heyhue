import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { getKnownBridgeCredential, listKnownBridges, reconnectKnownBridge, type KnownBridge } from '../api/hueRemote'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'
import type { BridgeConfig, ConnectionMode } from '../lib/storage'
import { DataBox } from './DataBox'
import { ForgetBridgeDialog } from './ForgetBridgeDialog'
import { PairBridge } from './PairBridge'
import { RefreshSpinner } from './RefreshSpinner'
import { RemoteBridgePanel } from './RemoteBridgePanel'

function formatLastSeen(timestampMs: number): string {
  const deltaS = Math.max(0, (Date.now() - timestampMs) / 1000)
  if (deltaS < 60) return 'just now'
  if (deltaS < 3600) return `${Math.floor(deltaS / 60)}m ago`
  if (deltaS < 86400) return `${Math.floor(deltaS / 3600)}h ago`
  return `${Math.floor(deltaS / 86400)}d ago`
}

interface BridgeOverlayProps {
  open: boolean
  onClose: () => void
  mode: ConnectionMode
  onSelectMode: (mode: ConnectionMode) => void
  config: BridgeConfig | null
  connectionStatus: 'connected' | 'unreachable' | 'connecting' | 'none'
  onPaired: (config: BridgeConfig) => void
  onForget: () => void
  bridgeConfigData: unknown
  onRefresh: () => void
  refreshDisabled: boolean
  refreshing: boolean
}

export function BridgeOverlay({
  open,
  onClose,
  mode,
  onSelectMode,
  config,
  connectionStatus,
  onPaired,
  onForget,
  bridgeConfigData,
  onRefresh,
  refreshDisabled,
  refreshing,
}: BridgeOverlayProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)

  const [knownBridges, setKnownBridges] = useState<KnownBridge[]>([])
  useEffect(() => {
    if (!open || mode !== 'local') return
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
  }, [open, mode])

  const [switchingId, setSwitchingId] = useState<string | null>(null)
  const [switchError, setSwitchError] = useState<string | null>(null)
  const [reconnectingId, setReconnectingId] = useState<string | null>(null)
  const [pairingNew, setPairingNew] = useState(false)

  const [revealedAppKey, setRevealedAppKey] = useState<string | null>(null)
  const [revealing, setRevealing] = useState(false)
  const [revealError, setRevealError] = useState<string | null>(null)
  useEffect(() => {
    if (!open) {
      // oxlint-disable-next-line react/set-state-in-effect -- resetting on close is intentional here
      setRevealedAppKey(null)
      setRevealError(null)
    }
  }, [open])

  const handleReveal = async () => {
    if (!config) return
    const bridgeId = knownBridges.find((b) => b.ip === config.bridgeIp)?.bridgeId
    if (!bridgeId) {
      setRevealError('Bridge id not known yet -- try again in a moment.')
      return
    }
    setRevealing(true)
    setRevealError(null)
    try {
      const credential = await getKnownBridgeCredential(bridgeId)
      if (!credential) {
        setRevealError('That pairing is no longer available -- forget this bridge and pair again.')
        return
      }
      setRevealedAppKey(credential.appKey)
    } catch (err) {
      setRevealError(err instanceof Error ? err.message : 'Failed to reveal app key.')
    } finally {
      setRevealing(false)
    }
  }

  const handleReconnect = async (bridge: KnownBridge) => {
    setReconnectingId(bridge.bridgeId)
    setSwitchError(null)
    try {
      await reconnectKnownBridge(bridge.bridgeId)
      const reconnected = { lastSeenAt: Date.now(), eventstream: 'connecting' as const }
      setKnownBridges((bridges) => bridges.map((b) => (b.bridgeId === bridge.bridgeId ? { ...b, ...reconnected } : b)))
    } catch (err) {
      setSwitchError(err instanceof Error ? err.message : 'Failed to reconnect.')
    } finally {
      setReconnectingId(null)
    }
  }

  const handleSwitch = async (bridge: KnownBridge) => {
    setSwitchingId(bridge.bridgeId)
    setSwitchError(null)
    try {
      const credential = await getKnownBridgeCredential(bridge.bridgeId)
      if (!credential) {
        setSwitchError('That pairing is no longer available -- forget this bridge and pair again.')
        return
      }
      onPaired({ bridgeIp: credential.ip, appKey: credential.appKey, clientKey: credential.clientKey })
    } catch (err) {
      setSwitchError(err instanceof Error ? err.message : 'Failed to switch bridges.')
    } finally {
      setSwitchingId(null)
    }
  }

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    dialog.addEventListener('close', onClose)
    return () => dialog.removeEventListener('close', onClose)
  }, [onClose])

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) dialog.close()
  }

  const [confirmingForget, setConfirmingForget] = useState(false)

  return (
    <dialog ref={dialogRef} className="form-dialog bridge-overlay" onClick={handleBackdropClick}>
      <div className="bridge-overlay-header">
        <h3>Bridge connection</h3>
        <button type="button" onClick={onRefresh} disabled={refreshDisabled}>
          {refreshing ? <RefreshSpinner label="Loading bridge data" /> : 'Refresh'}
        </button>
      </div>

      <div className="mode-tabs">
        <button
          type="button"
          className={mode === 'local' ? 'active' : undefined}
          onClick={() => onSelectMode('local')}
        >
          Local
        </button>
        <button
          type="button"
          className={mode === 'remote' ? 'active' : undefined}
          onClick={() => onSelectMode('remote')}
        >
          Remote
        </button>
      </div>

      <div className="panel">
        {mode === 'local' ? (
          <div>
            {config && (
              <div>
                <p>
                  Paired with bridge <code>{config.bridgeIp}</code>.
                </p>
                <p>
                  App key:{' '}
                  {config.appKey || revealedAppKey ? (
                    <code>{config.appKey ?? revealedAppKey}</code>
                  ) : (
                    <button type="button" onClick={handleReveal} disabled={revealing}>
                      {revealing ? <RefreshSpinner label="Revealing app key" /> : 'Reveal app key'}
                    </button>
                  )}
                </p>
                {revealError && <p role="alert">{revealError}</p>}
                <button type="button" onClick={() => setConfirmingForget(true)}>
                  Forget bridge
                </button>
                <ForgetBridgeDialog
                  open={confirmingForget}
                  bridgeIp={config.bridgeIp}
                  onCancel={() => setConfirmingForget(false)}
                  onConfirm={onForget}
                />
              </div>
            )}

            {knownBridges.length > 0 && (
              <div className="known-bridges">
                <span className="discovery-header">Known bridges</span>
                <ul className="known-bridge-list">
                  {knownBridges.map((bridge) => {
                    const isCurrent = config?.bridgeIp === bridge.ip
                    const isSwitching = switchingId === bridge.bridgeId
                    return (
                      <li key={bridge.bridgeId} className="known-bridge-row">
                        <span className="known-bridge-ip">
                          {bridge.ip}
                          {!bridge.hasClientKey && (
                            <span
                              className="known-bridge-no-clientkey"
                              title="No clientKey on file for this bridge yet -- Entertainment streaming will need a re-pair before it works."
                            >
                              {' '}
                              ⚠
                            </span>
                          )}
                        </span>
                        <span className="known-bridge-seen">
                          {formatLastSeen(bridge.lastSeenAt)}
                          {bridge.eventstream === 'retrying' && ' · not answering, retrying'}
                          {bridge.eventstream === 'paused' && ' · not answering, paused'}
                        </span>
                        {(bridge.eventstream === 'retrying' || bridge.eventstream === 'paused') && (
                          <button
                            type="button"
                            title="Automations and event logging need this connection. HeyHue stops trying after a day without an answer."
                            onClick={() => void handleReconnect(bridge)}
                            disabled={reconnectingId !== null}
                          >
                            {reconnectingId === bridge.bridgeId ? 'Reconnecting…' : 'Reconnect'}
                          </button>
                        )}
                        {isCurrent ? (
                          <span
                            className={`known-bridge-badge${
                              connectionStatus === 'unreachable'
                                ? ' known-bridge-badge-unreachable'
                                : connectionStatus === 'connecting'
                                  ? ' known-bridge-badge-connecting'
                                  : ''
                            }`}
                          >
                            {connectionStatus === 'unreachable'
                              ? 'Unreachable'
                              : connectionStatus === 'connecting'
                                ? 'Current (connecting…)'
                                : 'Current'}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleSwitch(bridge)}
                            disabled={switchingId !== null}
                          >
                            {isSwitching ? 'Switching…' : 'Switch'}
                          </button>
                        )}
                      </li>
                    )
                  })}
                </ul>
                {switchError && <p role="alert">{switchError}</p>}
              </div>
            )}

            {config ? (
              pairingNew ? (
                <PairBridge
                  onPaired={(next) => {
                    setPairingNew(false)
                    onPaired(next)
                  }}
                />
              ) : (
                <button type="button" onClick={() => setPairingNew(true)}>
                  Pair a different bridge
                </button>
              )
            ) : (
              <PairBridge onPaired={onPaired} />
            )}
          </div>
        ) : (
          <RemoteBridgePanel />
        )}
      </div>

      {bridgeConfigData !== undefined && <DataBox title="config" value={bridgeConfigData} />}

      <div className="dialog-actions">
        <button type="button" onClick={() => dialogRef.current?.close()}>
          Close
        </button>
      </div>
    </dialog>
  )
}
