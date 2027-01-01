import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { SERVER_URL } from '../api/hueRemote'
import { clearPairingToken, loadPairingToken, savePairingToken } from '../lib/storage'
import { CopyButton } from './CopyButton'

interface PairingStatus {
  required: boolean
  authenticated: boolean
  lanIp: string | null
}

function pairingLink(token: string, lanIp: string | null): string {
  const isLoopback = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
  const origin = isLoopback && lanIp ? window.location.origin.replace(window.location.hostname, lanIp) : window.location.origin
  return `${origin}${window.location.pathname}?pair=${token}`
}

export function PairingSecuritySettings() {
  const [status, setStatus] = useState<PairingStatus | 'loading' | 'error'>('loading')
  const [newLink, setNewLink] = useState<string | null>(null)
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (newLink) QRCode.toDataURL(newLink, { width: 200, errorCorrectionLevel: 'H' }).then(setQrDataUrl).catch((err) => console.error('[pairing-qr]', err))
  }, [newLink])

  const refresh = () => {
    fetch(`${SERVER_URL}/pairing/status`)
      .then((res) => res.json())
      .then(setStatus)
      .catch(() => setStatus('error'))
  }
  useEffect(refresh, [])

  const enable = async () => {
    setBusy(true)
    try {
      const res = await fetch(`${SERVER_URL}/pairing/enable`, { method: 'POST' })
      const { token } = await res.json()
      savePairingToken(token)
      setNewLink(pairingLink(token, typeof status === 'object' ? status.lanIp : null))
      refresh()
    } finally {
      setBusy(false)
    }
  }

  const disable = async () => {
    setBusy(true)
    try {
      await fetch(`${SERVER_URL}/pairing/disable`, { method: 'POST' })
      clearPairingToken()
      setNewLink(null)
      setQrDataUrl(null)
      refresh()
    } finally {
      setBusy(false)
    }
  }

  const showLink = () => {
    const token = loadPairingToken()
    if (token) setNewLink(pairingLink(token, typeof status === 'object' ? status.lanIp : null))
  }

  const regenerate = async () => {
    setBusy(true)
    try {
      const res = await fetch(`${SERVER_URL}/pairing/regenerate`, { method: 'POST' })
      const { token } = await res.json()
      savePairingToken(token)
      setNewLink(pairingLink(token, typeof status === 'object' ? status.lanIp : null))
    } finally {
      setBusy(false)
    }
  }

  if (status === 'loading') return <p className="field-hint">Loading…</p>
  if (status === 'error') return <p role="alert">Couldn&apos;t reach the backend.</p>

  return (
    <>
      <p className="field-hint settings-intro">
        HeyHue's backend has no login of its own -- fine on a household LAN only you can reach, but worth locking
        down the moment this is reachable from anywhere less trusted (a port-forward, a VPS, a shared network).
        Turning this on requires a pairing link on every browser/device before it can control anything; share the
        link below with each one (it's saved automatically the moment that browser opens it).
      </p>

      {!status.required && (
        <div className="settings-row">
          <button type="button" className="button-primary" disabled={busy} onClick={() => void enable()}>
            Require a pairing link
          </button>
        </div>
      )}

      {status.required && (
        <>
          <div className="settings-row">
            <span>🔒 Pairing required -- this browser {status.authenticated ? 'is' : 'is NOT'} paired.</span>
          </div>
          {!newLink && status.authenticated && (
            <div className="settings-row">
              <button type="button" onClick={showLink}>
                Show pairing link
              </button>
            </div>
          )}
          {newLink && (
            <>
              <div className="settings-row">
                <code className="pairing-link">{newLink}</code>
                <CopyButton getText={() => newLink} label="Copy pairing link" />
              </div>
              {qrDataUrl && (
                <div className="settings-row">
                  <div className="pairing-qr-wrap">
                    <img src={qrDataUrl} alt="Pairing QR code" className="pairing-qr" />
                    <img src="/favicon.png" alt="" className="pairing-qr-logo" />
                  </div>
                </div>
              )}
              <p className="field-hint">
                Scan with another device's camera to pair it instantly -- no typing, nothing leaves your network.
                Share this with as many devices as you like; it keeps working on all of them until you regenerate.
              </p>
            </>
          )}
          <p className="field-hint">
            "Regenerate" invalidates every previously-shared link at once -- use it if a paired phone/browser was
            lost. "Turn off" removes the requirement entirely; the existing link (and every browser already paired
            with it) stays valid for next time you turn it back on, unless you regenerate first. Locked out entirely
            (lost every paired browser)? Run <code>npm run reset-pairing</code> in <code>server/</code> on the
            machine HeyHue runs on.
          </p>
          <div className="settings-row">
            <button type="button" disabled={busy} onClick={() => void regenerate()}>
              Regenerate link
            </button>
            <button type="button" disabled={busy} onClick={() => void disable()}>
              Turn off
            </button>
          </div>
        </>
      )}
    </>
  )
}
