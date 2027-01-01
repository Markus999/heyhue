import type { BridgeEntertainmentService, BridgeGroup, BridgeLightRef, Device } from './bridgeSource'
import type { DevicePosition } from '../api/hueDevicePositions'

export type SelectorCapability = 'color' | 'colorTemperature' | 'dimming' | 'gradient' | 'entertainment'

export type Selector =
  | { type: 'all' }
  | { type: 'resourceType'; value: string }
  | { type: 'archetype'; value: string }
  | { type: 'capability'; has: SelectorCapability }
  | { type: 'position'; axis: 'x' | 'y' | 'z'; op: '<' | '<=' | '>' | '>=' | '=='; value: number }
  | { type: 'function'; value: 'functional' | 'decorative' | 'mixed' }
  | { type: 'on'; value: boolean }
  | { type: 'name'; contains: string }
  | { type: 'distance'; from: { x: number; y: number; z?: number }; within: number }
  | { type: 'random'; of: Selector; fraction: number }
  | { type: 'all_of'; selectors: Selector[] }
  | { type: 'any_of'; selectors: Selector[] }
  | { type: 'not'; selector: Selector }
  | { type: 'nth'; of: Selector; every: number; offset?: number }
  | { type: 'remaining' }
  | {
      type: 'rotator'
      of: Selector
      direction: 'cw' | 'ccw'
      degreesPerSecond: number
      equalizeSteps?: boolean
      center: { type: 'lampsCentroid' } | { type: 'roomCenter' } | { type: 'fixed'; x: number; y: number }
    }

export interface SelectorResource {
  id: string
  resourceType: string
  archetype?: string
  lightFunction?: string
  name: string
  on?: boolean
  capabilities: Set<SelectorCapability>
  position?: { x?: number; y?: number; z?: number }
  gradientPointsCapable?: number
}

function matchesOne(selector: Selector, resource: SelectorResource): boolean {
  switch (selector.type) {
    case 'all':
      return true
    case 'resourceType':
      return resource.resourceType === selector.value
    case 'archetype':
      return resource.archetype === selector.value
    case 'function':
      return resource.lightFunction === selector.value
    case 'on':
      return resource.on === selector.value
    case 'name':
      return resource.name.toLowerCase().includes(selector.contains.toLowerCase())
    case 'distance': {
      const x = resource.position?.x
      const y = resource.position?.y
      if (x === undefined || y === undefined) return false
      const z = resource.position?.z ?? 0
      const dx = x - selector.from.x
      const dy = y - selector.from.y
      const dz = z - (selector.from.z ?? 0)
      return Math.sqrt(dx * dx + dy * dy + dz * dz) <= selector.within
    }
    case 'random':
      return matchesOne(selector.of, resource) && Math.random() < selector.fraction
    case 'capability':
      return resource.capabilities.has(selector.has)
    case 'position': {
      const value = resource.position?.[selector.axis]
      if (value === undefined) return false
      switch (selector.op) {
        case '<':
          return value < selector.value
        case '<=':
          return value <= selector.value
        case '>':
          return value > selector.value
        case '>=':
          return value >= selector.value
        case '==':
          return value === selector.value
      }
      return false
    }
    case 'all_of':
      return selector.selectors.every((s) => matchesOne(s, resource))
    case 'any_of':
      return selector.selectors.some((s) => matchesOne(s, resource))
    case 'not':
      return !matchesOne(selector.selector, resource)
    case 'nth':
    case 'remaining':
    case 'rotator':
      return false
  }
}

function normalizeAngleDegrees(deg: number): number {
  return ((deg % 360) + 360) % 360
}

function rotatorSortedCandidates(selector: Extract<Selector, { type: 'rotator' }>, resources: SelectorResource[]): { id: string; angle: number }[] {
  const candidates = resources.filter((r) => matchesOne(selector.of, r) && r.position?.x !== undefined && r.position?.y !== undefined)
  if (candidates.length === 0) return []

  const center =
    selector.center.type === 'fixed'
      ? { x: selector.center.x, y: selector.center.y }
      : selector.center.type === 'roomCenter'
        ? { x: 0.5, y: 0.5 }
        : {
            x: candidates.reduce((sum, r) => sum + r.position!.x!, 0) / candidates.length,
            y: candidates.reduce((sum, r) => sum + r.position!.y!, 0) / candidates.length,
          }

  const sorted = candidates
    .map((r) => ({
      id: r.id,
      angle: normalizeAngleDegrees(Math.atan2(r.position!.y! - center.y, r.position!.x! - center.x) * (180 / Math.PI)),
    }))
    .sort((a, b) => a.angle - b.angle)

  return selector.equalizeSteps ? sorted.map((entry, i) => ({ id: entry.id, angle: (i * 360) / sorted.length })) : sorted
}

function resolveRotatorMatchIds(selector: Extract<Selector, { type: 'rotator' }>, resources: SelectorResource[], elapsedMs: number): string[] {
  const withAngle = rotatorSortedCandidates(selector, resources)
  if (withAngle.length === 0) return []
  const sign = selector.direction === 'cw' ? 1 : -1
  const currentAngle = normalizeAngleDegrees(sign * selector.degreesPerSecond * (elapsedMs / 1000))

  let winningAngle = withAngle[withAngle.length - 1].angle
  for (const entry of withAngle) {
    if (entry.angle <= currentAngle) winningAngle = entry.angle
    else break
  }
  return withAngle.filter((entry) => entry.angle === winningAngle).map((entry) => entry.id)
}

function rotatorSegmentIndexAt(withAngle: { id: string; angle: number }[], direction: 'cw' | 'ccw', degreesPerSecond: number, elapsedMs: number): number {
  const n = withAngle.length
  if (degreesPerSecond <= 0) return 0
  const sign = direction === 'cw' ? 1 : -1
  const rate = sign * degreesPerSecond
  const unwound = rate * (elapsedMs / 1000)
  const lap = Math.floor(unwound / 360)
  const normalized = unwound - lap * 360
  let winIdx = n - 1
  for (let i = 0; i < n; i++) {
    if (withAngle[i].angle <= normalized) winIdx = i
    else break
  }
  const effectiveLap = normalized < withAngle[0].angle ? lap - 1 : lap
  return effectiveLap * n + winIdx
}

function rotatorSegmentStartElapsedMs(
  withAngle: { id: string; angle: number }[],
  direction: 'cw' | 'ccw',
  degreesPerSecond: number,
  segIndex: number,
): number {
  if (degreesPerSecond <= 0) return 0
  const n = withAngle.length
  const sign = direction === 'cw' ? 1 : -1
  const rate = sign * degreesPerSecond
  const lap = Math.floor(segIndex / n)
  const idx = ((segIndex % n) + n) % n
  const startUnwoundAngle = lap * 360 + withAngle[idx].angle
  return (startUnwoundAngle / rate) * 1000
}

export interface RotatorHit {
  id: string
  turnStartElapsedMs: number
}

export function rotatorCatchUpHits(
  selector: Extract<Selector, { type: 'rotator' }>,
  resources: SelectorResource[],
  prevSegIndex: number | null,
  elapsedMs: number,
): { segIndex: number; hits: RotatorHit[] } | null {
  const withAngle = rotatorSortedCandidates(selector, resources)
  const n = withAngle.length
  if (n === 0) return null
  const segIndex = rotatorSegmentIndexAt(withAngle, selector.direction, selector.degreesPerSecond, elapsedMs)
  const idsAtSegment = (seg: number): string[] => {
    const idx = ((seg % n) + n) % n
    return withAngle.filter((entry) => entry.angle === withAngle[idx].angle).map((entry) => entry.id)
  }
  const hits: RotatorHit[] = []
  const pushSegment = (seg: number) => {
    const turnStartElapsedMs = rotatorSegmentStartElapsedMs(withAngle, selector.direction, selector.degreesPerSecond, seg)
    for (const id of idsAtSegment(seg)) hits.push({ id, turnStartElapsedMs })
  }
  if (prevSegIndex === null) {
    pushSegment(segIndex)
    return { segIndex, hits }
  }
  const delta = segIndex - prevSegIndex
  if (delta === 0) {
    pushSegment(segIndex)
    return { segIndex, hits }
  }
  const dir = delta > 0 ? 1 : -1
  const steps = Math.min(Math.abs(delta), n)
  for (let k = 1; k <= steps; k++) pushSegment(prevSegIndex + dir * k)
  return { segIndex, hits }
}

export function sortMatches(resources: SelectorResource[]): SelectorResource[] {
  return [...resources].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}

export function resolveSelector(selector: Selector, resources: SelectorResource[], elapsedMs = 0): string[] {
  if (selector.type === 'nth') {
    const matched = sortMatches(resources.filter((r) => matchesOne(selector.of, r)))
    const offset = selector.offset ?? 0
    return matched.filter((_, i) => i >= offset && (i - offset) % selector.every === 0).map((r) => r.id)
  }
  if (selector.type === 'remaining') return []
  if (selector.type === 'rotator') return resolveRotatorMatchIds(selector, resources, elapsedMs)
  return resources.filter((r) => matchesOne(selector, r)).map((r) => r.id)
}

export function resolveSelectorsInSequence(selectors: Selector[], resources: SelectorResource[], elapsedMs = 0): string[][] {
  const matchedSoFar = new Set<string>()
  const results: string[][] = []
  for (const selector of selectors) {
    const matchIds =
      selector.type === 'remaining' ? resources.filter((r) => !matchedSoFar.has(r.id)).map((r) => r.id) : resolveSelector(selector, resources, elapsedMs)
    for (const id of matchIds) matchedSoFar.add(id)
    results.push(matchIds)
  }
  return results
}

const SELECTABLE_RESOURCE_TYPES = new Set(['light', 'motion', 'temperature', 'light_level', 'button', 'relative_rotary', 'contact', 'tamper'])

export function buildRoomSelectorContext(
  room: BridgeGroup,
  devices: Device[],
  lights: BridgeLightRef[],
  positions: DevicePosition[],
  entertainmentServices: BridgeEntertainmentService[] = [],
  roomHeightM?: number,
): SelectorResource[] {
  const deviceIds = new Set((room.children ?? []).filter((c) => c.rtype === 'device').map((c) => c.rid))
  const renderableLightIds = new Set(
    entertainmentServices.filter((s) => s.renderer && s.renderer_reference).map((s) => s.renderer_reference!.rid),
  )
  const resolvePosition = (position: DevicePosition | undefined): SelectorResource['position'] => {
    if (!position) return undefined
    const z = roomHeightM ? (position.z ?? 0) / roomHeightM : undefined
    return { x: position.x, y: position.y, z }
  }
  const resources: SelectorResource[] = []
  for (const device of devices) {
    if (!deviceIds.has(device.id)) continue
    const position = positions.find((p) => p.deviceId === device.id)
    for (const service of device.services ?? []) {
      if (!SELECTABLE_RESOURCE_TYPES.has(service.rtype)) continue
      if (service.rtype === 'light') {
        const light = lights.find((l) => l.id === service.rid)
        const capabilities = new Set<SelectorCapability>()
        if (light?.color) capabilities.add('color')
        if (light?.color_temperature) capabilities.add('colorTemperature')
        if (light?.dimming) capabilities.add('dimming')
        if (light?.gradient) capabilities.add('gradient')
        if (renderableLightIds.has(service.rid)) capabilities.add('entertainment')
        resources.push({
          id: service.rid,
          resourceType: 'light',
          archetype: device.metadata?.archetype,
          lightFunction: light?.metadata?.function,
          name: light?.metadata?.name ?? device.metadata?.name ?? service.rid,
          on: light?.on?.on,
          capabilities,
          position: resolvePosition(position),
          gradientPointsCapable: light?.gradient?.points_capable,
        })
      } else {
        resources.push({
          id: service.rid,
          resourceType: service.rtype,
          archetype: device.metadata?.archetype,
          name: device.metadata?.name ?? service.rid,
          capabilities: new Set(),
          position: resolvePosition(position),
        })
      }
    }
  }
  return resources
}
