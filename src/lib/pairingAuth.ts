import { SERVER_URL } from '../api/hueRemote'
import { loadPairingToken } from './storage'

const PAIRING_TOKEN_HEADER = 'x-heyhue-pairing-token'

export function installPairingAuthFetch(): void {
  const realFetch = window.fetch.bind(window)
  window.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const token = url.startsWith(SERVER_URL) ? loadPairingToken() : null
    if (!token) return realFetch(input, init)
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    headers.set(PAIRING_TOKEN_HEADER, token)
    return realFetch(input, { ...init, headers })
  }
}

export function withPairingToken(url: string): string {
  const token = loadPairingToken()
  if (!token) return url
  const separator = url.includes('?') ? '&' : '?'
  return `${url}${separator}pairing_token=${encodeURIComponent(token)}`
}
