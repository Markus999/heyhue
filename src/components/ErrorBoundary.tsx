import { Component, type ReactNode } from 'react'
import { reportClientError } from '../api/clientErrors'
import { buildIssueUrl } from '../lib/issueReport'

interface ErrorBoundaryState {
  error: unknown
  failed: boolean
}

function reloadPastCache() {
  fetch(window.location.href, { cache: 'reload' })
    .catch(() => {})
    .finally(() => window.location.reload())
}

export class ErrorBoundary extends Component<{ children: ReactNode; viewOnly?: boolean }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null, failed: false }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { error, failed: true }
  }

  componentDidCatch(error: unknown) {
    reportClientError(error)
  }

  render() {
    if (!this.state.failed) return this.props.children
    const { error } = this.state
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error)
    const { viewOnly } = this.props
    return (
      <div className={viewOnly ? 'startup-message view-error' : 'startup-message'} role="alert">
        {viewOnly ? <h2>This view ran into a problem</h2> : <h1>HeyHue ran into a problem</h1>}
        <p>
          <em>To err is hueman.</em>
        </p>
        <p className="startup-message-detail">{message}</p>
        <p className="startup-message-detail">{navigator.userAgent}</p>
        {viewOnly ? (
          <>
            <p>The other tabs still work.</p>
            <button type="button" onClick={() => this.setState({ error: null, failed: false })}>
              Try again
            </button>
          </>
        ) : (
          <button type="button" onClick={reloadPastCache}>
            Force reload
          </button>
        )}
        <p>
          Still broken?{' '}
          <a href={buildIssueUrl(message)} target="_blank" rel="noreferrer">
            Report it on GitHub
          </a>
          . The details above are filled in for you, and nothing is posted until you submit it.
        </p>
      </div>
    )
  }
}
