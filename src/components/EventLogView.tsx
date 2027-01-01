import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { clearLoggedEvents, listLoggedEvents, type LoggedEvent } from '../api/hueEvents'
import { CopyButton } from './CopyButton'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'
import { loadEventLogPageSize, saveEventLogPageSize } from '../lib/storage'

type SortKey = 'receivedAt' | 'resourceType' | 'resourceId'

const PAGE_SIZE_OPTIONS = [25, 50, 100, 250, 500, 1000, 4000]
const DEFAULT_PAGE_SIZE = 100

const SEARCH_DEBOUNCE_MS = 300

export function EventLogView() {
  const [events, setEvents] = useState<LoggedEvent[]>([])
  const [total, setTotal] = useState(0)
  const [filteredTotal, setFilteredTotal] = useState(0)
  const [resourceTypes, setResourceTypes] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [flushing, setFlushing] = useState(false)
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'receivedAt', dir: 'desc' })
  const [selectedEvent, setSelectedEvent] = useState<LoggedEvent | null>(null)
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(() => loadEventLogPageSize() ?? DEFAULT_PAGE_SIZE)

  const toggleSort = (key: SortKey) => {
    setSort((prev) => (prev.key === key ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }))
  }

  useEffect(() => {
    const handle = setTimeout(() => setDebouncedSearch(search), SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(handle)
  }, [search])

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- reacting to search/typeFilter/sort/pageSize (props-like filter state), not looping on its own state
    setPage(0)
  }, [debouncedSearch, typeFilter, sort, pageSize])

  const pageCount = Math.max(1, Math.ceil(filteredTotal / pageSize))
  const clampedPage = Math.min(page, pageCount - 1)

  const fetchEvents = async () => {
    setLoading(true)
    try {
      const result = await listLoggedEvents({
        resourceType: typeFilter || undefined,
        search: debouncedSearch || undefined,
        sortKey: sort.key,
        sortDir: sort.dir,
        limit: pageSize,
        offset: clampedPage * pageSize,
      })
      setEvents(result.events)
      setTotal(result.total)
      setFilteredTotal(result.filteredTotal)
      setResourceTypes(result.resourceTypes)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load logged events.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void fetchEvents()
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- fetchEvents itself isn't memoized (closes over current filter/page state each render), including it would just be a less precise way of spelling out the same dependency list below
  }, [debouncedSearch, typeFilter, sort, clampedPage, pageSize])

  const handleFlush = async () => {
    if (!window.confirm(`Delete all ${total} logged events? This can't be undone.`)) return
    setFlushing(true)
    try {
      await clearLoggedEvents()
      await fetchEvents()
    } finally {
      setFlushing(false)
    }
  }

  return (
    <div className="data-box data-box-tall">
      <div className="event-log-toolbar">
        <select
          name="event-log-type-filter"
          className="event-log-type-select"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          aria-label="Filter by event type"
        >
          <option value="">All types</option>
          {resourceTypes.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>

        <PaginationControls page={clampedPage} pageCount={pageCount} onChange={setPage} />

        <select
          name="event-log-page-size"
          className="event-log-page-size-select"
          value={pageSize}
          onChange={(e) => {
            const next = Number(e.target.value)
            setPageSize(next)
            saveEventLogPageSize(next)
          }}
          aria-label="Rows per page"
        >
          {PAGE_SIZE_OPTIONS.map((size) => (
            <option key={size} value={size}>
              {size}/page
            </option>
          ))}
        </select>

        <input
          type="search"
          name="event-log-search"
          className="event-log-filter"
          placeholder="Filter (matches type, id, and raw event data) -- e.g. &quot;secure&quot;"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Filter logged events"
        />

        <div className="header-button-row">
          {loading && (
            <span role="status" className="field-hint event-log-loading">
              Loading…
            </span>
          )}
          <button type="button" onClick={() => void fetchEvents()} disabled={loading}>
            Refresh
          </button>
          <button
            type="button"
            className="button-danger"
            onClick={() => void handleFlush()}
            disabled={flushing || total === 0}
          >
            {flushing ? 'Flushing…' : 'Flush log'}
          </button>
        </div>
      </div>

      {error && <p role="alert">{error}</p>}
      {!loading && total === 0 && <p className="entry-notice entry-notice-neutral">No events logged yet.</p>}
      {!loading && total > 0 && filteredTotal === 0 && (
        <p className="entry-notice entry-notice-neutral">
          No events match{typeFilter ? ` type "${typeFilter}"` : ''}
          {typeFilter && debouncedSearch ? ' and' : ''}
          {debouncedSearch ? ` "${debouncedSearch}"` : ''}.
        </p>
      )}

      {events.length > 0 && (
        <div className="event-log-table-wrap">
          <table className="event-log-table">
            <thead>
              <tr>
                <SortableHeader label="Time" sortKey="receivedAt" sort={sort} onSort={toggleSort} />
                <SortableHeader label="Type" sortKey="resourceType" sort={sort} onSort={toggleSort} />
                <SortableHeader label="ID" sortKey="resourceId" sort={sort} onSort={toggleSort} />
                <th>Raw</th>
                <th aria-label="Copy raw JSON" />
              </tr>
            </thead>
            <tbody>
              {events.map((event) => (
                <tr
                  key={event.id}
                  className="event-log-row"
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedEvent(event)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setSelectedEvent(event)
                    }
                  }}
                >
                  <td>{new Date(event.receivedAt).toLocaleString()}</td>
                  <td>{event.resourceType ?? '—'}</td>
                  <td>{event.resourceId ?? '—'}</td>
                  <td className="event-log-raw" title={JSON.stringify(event.raw)}>
                    <code>{JSON.stringify(event.raw)}</code>
                  </td>
                  <td>
                    <CopyButton getText={() => JSON.stringify(event.raw, null, 2)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pageCount > 1 && <PaginationControls page={clampedPage} pageCount={pageCount} onChange={setPage} />}

      {selectedEvent && <EventDetailDialog event={selectedEvent} onClose={() => setSelectedEvent(null)} />}
    </div>
  )
}

function PaginationControls({
  page,
  pageCount,
  onChange,
}: {
  page: number
  pageCount: number
  onChange: (updater: (prev: number) => number) => void
}) {
  return (
    <div className="event-log-pagination">
      <button type="button" onClick={() => onChange((p) => p - 1)} disabled={page === 0}>
        ← Prev
      </button>
      <span>
        Page {page + 1} of {pageCount}
      </span>
      <button type="button" onClick={() => onChange((p) => p + 1)} disabled={page >= pageCount - 1}>
        Next →
      </button>
    </div>
  )
}

function EventDetailDialog({ event, onClose }: { event: LoggedEvent; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    dialogRef.current?.showModal()
  }, [])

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

  return (
    <dialog ref={dialogRef} className="form-dialog form-dialog-wide" onClick={handleBackdropClick}>
      <h3>Event details</h3>
      <dl className="event-detail-fields">
        <dt>Time</dt>
        <dd>{new Date(event.receivedAt).toLocaleString()}</dd>
        <dt>Type</dt>
        <dd>{event.resourceType ?? '—'}</dd>
        <dt>ID</dt>
        <dd>
          {event.resourceId ? (
            <span className="copyable-value">
              {event.resourceId}
              <CopyButton getText={() => event.resourceId ?? ''} />
            </span>
          ) : (
            '—'
          )}
        </dd>
      </dl>
      <div className="raw-json-wrap">
        <CopyButton getText={() => JSON.stringify(event.raw, null, 2)} />
        <pre className="event-detail-raw">{JSON.stringify(event.raw, null, 2)}</pre>
      </div>
      <div className="dialog-actions">
        <button type="button" onClick={() => dialogRef.current?.close()}>
          Close
        </button>
      </div>
    </dialog>
  )
}

function SortableHeader({
  label,
  sortKey,
  sort,
  onSort,
}: {
  label: string
  sortKey: SortKey
  sort: { key: SortKey; dir: 'asc' | 'desc' }
  onSort: (key: SortKey) => void
}) {
  const active = sort.key === sortKey
  return (
    <th>
      <button type="button" className="event-log-sort-button" onClick={() => onSort(sortKey)}>
        {label}
        {active && <span aria-hidden="true">{sort.dir === 'asc' ? ' ▲' : ' ▼'}</span>}
      </button>
    </th>
  )
}
