const NEW_ISSUE_URL = 'https://github.com/Markus999/heyhue/issues/new'
const MAX_MESSAGE_LENGTH = 500

export function buildIssueUrl(message: string): string {
  const params = new URLSearchParams({
    template: 'bug_report.yml',
    title: `Error page: ${message.slice(0, 80)}`,
    error: message.slice(0, MAX_MESSAGE_LENGTH),
    browser: navigator.userAgent,
  })
  return `${NEW_ISSUE_URL}?${params}`
}
