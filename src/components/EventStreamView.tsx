import { useState } from 'react'
import type { StreamEntry } from '../hooks/useEventStream'
import {
  dismissEventStreamAutomationsNotice,
  loadEventStreamAutomationsNoticeDismissed,
  loadEventStreamTab,
  saveEventStreamTab,
} from '../lib/storage'
import { CopyButton } from './CopyButton'
import { EventLogView } from './EventLogView'
import { MarqueeText } from './MarqueeText'

interface EventStreamViewProps {
  entries: StreamEntry[]
  connected: boolean
  unsupported: boolean
  onNavigateToAutomations: () => void
}

function formatEntry(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2)
  } catch {
    return raw
  }
}

export function EventStreamView({ entries, connected, unsupported, onNavigateToAutomations }: EventStreamViewProps) {
  const [showLog, setShowLog] = useState(() => loadEventStreamTab() === 'log')
  const changeShowLog = (next: boolean) => {
    setShowLog(next)
    saveEventStreamTab(next ? 'log' : 'stream')
  }
  const [automationsNoticeDismissed, setAutomationsNoticeDismissed] = useState(loadEventStreamAutomationsNoticeDismissed)

  const handleDismissAutomationsNotice = () => {
    dismissEventStreamAutomationsNotice()
    setAutomationsNoticeDismissed(true)
  }

  return (
    <div>
      <div className="box-tabs">
        <button type="button" className={!showLog ? 'active' : undefined} onClick={() => changeShowLog(false)}>
          {unsupported ? (
            'Remote: no live stream'
          ) : (
            <>
              <span className={`stream-status${connected ? ' stream-status-live' : ''}`}>
                <span className="stream-status-dot" aria-hidden="true" />
                {connected ? 'Live' : 'Connecting…'}
              </span>
              <span className="stream-count">
                {entries.length} event{entries.length === 1 ? '' : 's'}
              </span>
            </>
          )}
        </button>
        <button type="button" className={showLog ? 'active' : undefined} onClick={() => changeShowLog(true)}>
          Logged Events
        </button>
        {!automationsNoticeDismissed && (
          <div className="automations-notice">
            <MarqueeText text="Hey, you can now also use the Event stream as an automation trigger!" />
            <button type="button" onClick={onNavigateToAutomations}>
              Go to Automations
            </button>
            <button type="button" className="icon-button automations-notice-dismiss" aria-label="Dismiss" onClick={handleDismissAutomationsNotice}>
              ✕
            </button>
          </div>
        )}
      </div>

      <div className="content-box">
        {showLog ? (
          <EventLogView />
        ) : unsupported ? (
          <p className="entry-notice entry-notice-neutral">
            Remote mode can't show a live event stream -- Philips' cloud API doesn't proxy the CLIP v2
            eventstream endpoint at all, confirmed by a 404 from every request. Switch to Local mode to
            watch events live -- the logged-events table above works regardless, since it's backed by the
            server's own local-bridge connection.
          </p>
        ) : (
          <div className="stream-log">
            {entries.length === 0 && <p className="entry-notice entry-notice-neutral">Waiting for the first event…</p>}
            {[...entries].reverse().map((entry) => (
              <div key={entry.id} className="stream-entry">
                <div className="stream-entry-time">{new Date(entry.receivedAt).toLocaleTimeString()}</div>
                <div className="raw-json-wrap">
                  <CopyButton getText={() => formatEntry(entry.raw)} />
                  <pre className="stream-entry-body">{formatEntry(entry.raw)}</pre>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
