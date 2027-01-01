import crypto from 'node:crypto'
import os from 'node:os'
import { getSetting, setSetting } from './db.js'
import { decryptSecret, encryptSecret } from './secretCrypto.js'

export const PAIRING_TOKEN_HEADER = 'x-heyhue-pairing-token'

function bestLanIpv4() {
  const candidates = Object.entries(os.networkInterfaces())
    .flatMap(([name, addrs]) => (addrs ?? []).map((addr) => ({ name, ...addr })))
    .filter((a) => a.family === 'IPv4' && !a.internal)
  const real = candidates.filter((a) => !/^(br-|docker|veth|tun|tailscale)/.test(a.name))
  return (real[0] ?? candidates[0])?.address ?? null
}

function generateToken() {
  return crypto.randomBytes(32).toString('hex')
}

function currentToken() {
  const encrypted = getSetting('pairingTokenEncrypted')
  return encrypted ? decryptSecret(encrypted) : null
}

function tokensMatch(a, b) {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB)
}

export function pairingAuthMiddleware(req, res, next) {
  const required = Boolean(getSetting('pairingRequired'))
  const stored = required ? currentToken() : null
  const queryToken = typeof req.query.pairing_token === 'string' ? req.query.pairing_token : undefined
  const candidate = req.header(PAIRING_TOKEN_HEADER) ?? queryToken
  req.pairingAuthenticated = !required || (Boolean(stored) && Boolean(candidate) && tokensMatch(candidate, stored))
  if (req.path === '/pairing/status') return next()
  if (req.path.startsWith('/webhooks/')) return next()
  if (required && !req.pairingAuthenticated) return res.status(401).json({ error: 'Pairing token required' })
  next()
}

export function getPairingStatus(req) {
  return { required: Boolean(getSetting('pairingRequired')), authenticated: req.pairingAuthenticated, lanIp: bestLanIpv4() }
}

export function enablePairing() {
  const token = currentToken() ?? generateToken()
  setSetting('pairingTokenEncrypted', encryptSecret(token))
  setSetting('pairingRequired', true)
  return token
}

export function disablePairing() {
  setSetting('pairingRequired', false)
}

export function regeneratePairingToken() {
  const token = generateToken()
  setSetting('pairingTokenEncrypted', encryptSecret(token))
  return token
}
