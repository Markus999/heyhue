import { useEffect, useRef, useState } from 'react'
import { SERVER_URL } from '../api/hueRemote'
import { withPairingToken } from '../lib/pairingAuth'
import type { BridgeSource } from '../lib/bridgeSource'

export interface StreamEntry {
  id: number
  receivedAt: string
  raw: string
}

const MAX_ENTRIES = 500

function streamUrl(source: BridgeSource): string {
  if (source.kind === 'local') {
    return withPairingToken(`${SERVER_URL}/local/eventstream?ip=${encodeURIComponent(source.bridgeIp)}`)
  }
  return withPairingToken(`${SERVER_URL}/remote/eventstream`)
}

export function useEventStream(source: BridgeSource | null, onMessage?: (raw: string) => void) {
  const [entries, setEntries] = useState<StreamEntry[]>([])
  const [connected, setConnected] = useState(false)
  const [unsupported, setUnsupported] = useState(false)
  const onMessageRef = useRef(onMessage)
  useEffect(() => {
    onMessageRef.current = onMessage
  }, [onMessage])

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- resetting the log when the source changes is intentional here
    setEntries([])
    // oxlint-disable-next-line react/set-state-in-effect
    setConnected(false)
    // oxlint-disable-next-line react/set-state-in-effect
    setUnsupported(false)

    if (!source) return

    let nextId = 0
    const eventSource = new EventSource(streamUrl(source))

    eventSource.onopen = () => setConnected(true)
    eventSource.onerror = () => setConnected(false)
    eventSource.onmessage = (event) => {
      onMessageRef.current?.(event.data)
      const entry: StreamEntry = { id: nextId++, receivedAt: new Date().toISOString(), raw: event.data }
      setEntries((prev) => {
        const next = [...prev, entry]
        return next.length > MAX_ENTRIES ? next.slice(next.length - MAX_ENTRIES) : next
      })
    }
    eventSource.addEventListener('unsupported', () => setUnsupported(true))

    return () => {
      eventSource.close()
    }
  }, [source])

  return { entries, connected, unsupported }
}
