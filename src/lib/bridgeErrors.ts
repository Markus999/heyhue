interface BridgeLimitViolation {
  keyword: string
  actual: unknown
  expected: unknown
  instanceRef: string
}

function findLimitViolations(node: unknown, seen = new Set<string>()): BridgeLimitViolation[] {
  if (!node || typeof node !== 'object') return []
  const results: BridgeLimitViolation[] = []
  for (const [keyword, value] of Object.entries(node as Record<string, unknown>)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const v = value as { instanceRef?: unknown; actual?: unknown; expected?: unknown }
      if (typeof v.instanceRef === 'string' && 'actual' in v && 'expected' in v) {
        const key = `${keyword}:${v.instanceRef}:${String(v.expected)}:${String(v.actual)}`
        if (!seen.has(key)) {
          seen.add(key)
          results.push({ keyword, actual: v.actual, expected: v.expected, instanceRef: v.instanceRef })
        }
      }
    }
    if (Array.isArray(value)) {
      for (const item of value) results.push(...findLimitViolations(item, seen))
    } else if (value && typeof value === 'object') {
      results.push(...findLimitViolations(value, seen))
    }
  }
  return results
}

function describeLimitViolation({ keyword, instanceRef, expected, actual }: BridgeLimitViolation): string {
  const ref = instanceRef.replace(/^#\//, '')
  if (keyword === 'maxLength') return `"${ref}" is too long (max ${expected} characters, got ${actual}).`
  if (keyword === 'maxItems') return `"${ref}" has too many entries (max ${expected}, got ${actual}).`
  return `"${ref}" failed a bridge limit (${keyword}: expected ${expected}, got ${actual}).`
}

function findDisallowedProperties(node: unknown, seen = new Set<string>()): string[] {
  if (!node || typeof node !== 'object') return []
  const results: string[] = []
  for (const value of Object.values(node as Record<string, unknown>)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const v = value as { disallowed?: unknown }
      if (typeof v.disallowed === 'string' && !seen.has(v.disallowed)) {
        seen.add(v.disallowed)
        results.push(v.disallowed)
      }
    }
    if (Array.isArray(value)) {
      for (const item of value) results.push(...findDisallowedProperties(item, seen))
    } else if (value && typeof value === 'object') {
      results.push(...findDisallowedProperties(value, seen))
    }
  }
  return results
}

function findEmptyValueViolations(node: unknown, seen = new Set<string>()): string[] {
  if (!node || typeof node !== 'object') return []
  const results: string[] = []
  for (const [keyword, value] of Object.entries(node as Record<string, unknown>)) {
    if ((keyword === 'pattern' || keyword === 'enum') && value && typeof value === 'object' && !Array.isArray(value)) {
      const v = value as { instanceRef?: unknown; actual?: unknown }
      if (typeof v.instanceRef === 'string' && v.actual === '' && !seen.has(v.instanceRef)) {
        seen.add(v.instanceRef)
        results.push(v.instanceRef)
      }
    }
    if (Array.isArray(value)) {
      for (const item of value) results.push(...findEmptyValueViolations(item, seen))
    } else if (value && typeof value === 'object') {
      results.push(...findEmptyValueViolations(value, seen))
    }
  }
  return results
}

export function humanizeBridgeError(message: string): string {
  try {
    const parsed: unknown = JSON.parse(message)
    const parts: string[] = []

    const disallowed = findDisallowedProperties(parsed)
    if (disallowed.length > 0) {
      parts.push(`The bridge doesn't accept ${disallowed.map((d) => `"${d}"`).join(', ')} here.`)
    }

    const empty = findEmptyValueViolations(parsed)
    if (empty.length > 0) {
      parts.push(`Something hasn't been fully picked yet (${empty.map((ref) => ref.replace(/^#\//, '')).join(', ')}).`)
    }

    const violations = findLimitViolations(parsed)
    if (violations.length > 0) {
      parts.push(describeLimitViolation(violations[0]))
    }

    if (parts.length > 0) return `The bridge rejected this: ${parts.join(' ')}`
  } catch {
  }
  return message
}
