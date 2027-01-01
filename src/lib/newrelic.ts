import { loadNewRelicConfigText, loadNewRelicEnabled } from './storage'

const REGEX_SENTINEL_PREFIX = '@@regex@@'

function reviveRegexes(value: unknown): unknown {
  if (typeof value === 'string' && value.startsWith(REGEX_SENTINEL_PREFIX)) {
    const literal = value.slice(REGEX_SENTINEL_PREFIX.length)
    const lastSlash = literal.lastIndexOf('/')
    try {
      return new RegExp(literal.slice(1, lastSlash), literal.slice(lastSlash + 1))
    } catch {
      return value
    }
  }
  if (Array.isArray(value)) return value.map(reviveRegexes)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, reviveRegexes(v)]))
  }
  return value
}

export function extractNewRelicSnippetConfig(raw: string): string | null {
  const result: Record<string, unknown> = {}
  for (const name of ['init', 'loader_config', 'info']) {
    const start = raw.indexOf(`NREUM.${name}=`)
    const braceStart = start === -1 ? -1 : raw.indexOf('{', start)
    if (braceStart === -1) return null
    let depth = 0
    let end = -1
    for (let i = braceStart; i < raw.length; i++) {
      if (raw[i] === '{') depth++
      else if (raw[i] === '}' && --depth === 0) {
        end = i
        break
      }
    }
    if (end === -1) return null
    const objectLiteral = raw.slice(braceStart, end + 1)
    const withTaggedRegexes = objectLiteral.replace(
      /(:\s*)(\/(?:[^/\\\n]|\\.)+\/[a-z]*)/g,
      (_, prefix: string, literal: string) => `${prefix}${JSON.stringify(REGEX_SENTINEL_PREFIX + literal)}`,
    )
    const withDoubleQuotes = withTaggedRegexes.replace(/'((?:\\.|[^'\\])*)'/g, (_, inner: string) =>
      JSON.stringify(inner.replace(/\\'/g, "'")),
    )
    const asJson = withDoubleQuotes.replace(/([{,]\s*)([A-Za-z_$][\w$]*)(\s*:)/g, '$1"$2"$3')
    try {
      result[name] = JSON.parse(asJson)
    } catch {
      return null
    }
  }
  return JSON.stringify(result, null, 2)
}

async function initNewRelic() {
  if (!__NEWRELIC_BROWSER_AGENT_AVAILABLE__) return
  if (!loadNewRelicEnabled()) return
  const raw = loadNewRelicConfigText()
  if (!raw.trim()) return

  try {
    const { BrowserAgent } = await import('@newrelic/browser-agent/loaders/browser-agent')
    new BrowserAgent(reviveRegexes(JSON.parse(raw)) as object)
  } catch (err) {
    console.warn("[newrelic] enabled in Settings, but the stored config JSON couldn't be parsed.", err)
  }
}

void initNewRelic()
