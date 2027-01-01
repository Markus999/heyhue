const MAX_REPORTS_PER_MINUTE = 10
const MAX_FIELD_LENGTH = 1000

let windowStartedAt = 0
let reportsInWindow = 0

function toSingleLine(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, MAX_FIELD_LENGTH) : ''
}

export function handleClientErrorReport(req, res) {
  const now = Date.now()
  if (now - windowStartedAt > 60_000) {
    windowStartedAt = now
    reportsInWindow = 0
  }
  if (++reportsInWindow > MAX_REPORTS_PER_MINUTE) return res.sendStatus(429)

  const message = toSingleLine(req.body?.message)
  if (!message) return res.sendStatus(400)

  const error = new Error(`${message} -- browser: ${toSingleLine(req.header('user-agent')) || 'unknown'}`)
  error.name = 'FrontendError'
  error.stack = [`${error.name}: ${error.message}`, toSingleLine(req.body?.stack)].filter(Boolean).join('\n    ')
  console.error(error)
  res.sendStatus(204)
}
