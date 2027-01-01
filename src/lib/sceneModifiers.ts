import { resolveSelector, type Selector, type SelectorResource } from './sceneSelectors'

export type Modifier =
  | {
      type: 'timeRange'
      startHour: number
      startMinute: number
      endHour: number
      endMinute: number
      days?: number[]
    }
  | {
      type: 'sensorThreshold'
      selector: Selector
      field: 'temperature' | 'light_level'
      op: '<' | '<=' | '>' | '>=' | '=='
      value: number
    }
  | {
      type: 'binaryState'
      selector: Selector
      field: 'motion' | 'contact' | 'tamper'
      value: boolean
    }

export type GetSensorAverage = (resourceIds: string[]) => number | null

export type GetSensorAny = (resourceIds: string[]) => boolean | null

function matchedIdsForField(selector: Selector, resources: SelectorResource[], field: string): string[] {
  const matchIds = new Set(resolveSelector(selector, resources))
  return resources.filter((r) => matchIds.has(r.id) && r.resourceType === field).map((r) => r.id)
}

export function evaluateModifier(
  modifier: Modifier,
  resources: SelectorResource[],
  getSensorAverage?: GetSensorAverage,
  getSensorAny?: GetSensorAny,
): boolean {
  switch (modifier.type) {
    case 'timeRange': {
      const now = new Date()
      if (modifier.days && modifier.days.length > 0 && !modifier.days.includes(now.getDay())) return false
      const nowMinutes = now.getHours() * 60 + now.getMinutes()
      const startMinutes = modifier.startHour * 60 + modifier.startMinute
      const endMinutes = modifier.endHour * 60 + modifier.endMinute
      if (startMinutes <= endMinutes) return nowMinutes >= startMinutes && nowMinutes < endMinutes
      return nowMinutes >= startMinutes || nowMinutes < endMinutes
    }
    case 'sensorThreshold': {
      if (!getSensorAverage) return true
      const ids = matchedIdsForField(modifier.selector, resources, modifier.field)
      const average = getSensorAverage(ids)
      if (average === null) return true
      switch (modifier.op) {
        case '<':
          return average < modifier.value
        case '<=':
          return average <= modifier.value
        case '>':
          return average > modifier.value
        case '>=':
          return average >= modifier.value
        case '==':
          return average === modifier.value
      }
      return true
    }
    case 'binaryState': {
      if (!getSensorAny) return true
      const ids = matchedIdsForField(modifier.selector, resources, modifier.field)
      const anyTrue = getSensorAny(ids)
      if (anyTrue === null) return true
      return anyTrue === modifier.value
    }
  }
}

export function evaluateModifiers(
  modifiers: Modifier[] | undefined,
  resources: SelectorResource[],
  getSensorAverage?: GetSensorAverage,
  getSensorAny?: GetSensorAny,
): boolean {
  if (!modifiers || modifiers.length === 0) return true
  const byType = new Map<Modifier['type'], Modifier[]>()
  for (const m of modifiers) {
    const group = byType.get(m.type)
    if (group) group.push(m)
    else byType.set(m.type, [m])
  }
  for (const group of byType.values()) {
    if (!group.some((m) => evaluateModifier(m, resources, getSensorAverage, getSensorAny))) return false
  }
  return true
}
