import { useCallback, useEffect, useState } from 'react'
import { getRemoteStatus, remoteLoginUrl, remoteLogout, type RemoteStatus } from '../api/hueRemote'

export function useRemoteBridge() {
  const [status, setStatus] = useState<RemoteStatus | null>(null)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(() => {
    getRemoteStatus()
      .then((s) => {
        setStatus(s)
        setError(null)
      })
      .catch((err: Error) => setError(err.message))
  }, [])

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('remote') === 'connected') {
      window.history.replaceState(null, '', window.location.pathname)
    }
    refresh()
  }, [refresh])

  const login = useCallback(() => {
    window.location.href = remoteLoginUrl()
  }, [])

  const logout = useCallback(() => {
    remoteLogout().then(refresh)
  }, [refresh])

  return { status, error, login, logout, refresh }
}
