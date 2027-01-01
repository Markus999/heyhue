import { getAnyBinary, getAveragedNumeric } from './sensorValueCache.js'

const SELECTABLE_RESOURCE_TYPES = new Set(['light', 'motion', 'temperature', 'light_level', 'button', 'relative_rotary', 'contact', 'tamper'])

function matchesOne(selector, resource) {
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

function sortMatches(resources) {
  return [...resources].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}

function normalizeAngleDegrees(deg) {
  return ((deg % 360) + 360) % 360
}

function rotatorSortedCandidates(selector, resources) {
  const candidates = resources.filter((r) => matchesOne(selector.of, r) && r.position?.x !== undefined && r.position?.y !== undefined)
  if (candidates.length === 0) return []

  const center =
    selector.center.type === 'fixed'
      ? { x: selector.center.x, y: selector.center.y }
      : selector.center.type === 'roomCenter'
        ? { x: 0.5, y: 0.5 }
        : {
            x: candidates.reduce((sum, r) => sum + r.position.x, 0) / candidates.length,
            y: candidates.reduce((sum, r) => sum + r.position.y, 0) / candidates.length,
          }

  const sorted = candidates
    .map((r) => ({ id: r.id, angle: normalizeAngleDegrees(Math.atan2(r.position.y - center.y, r.position.x - center.x) * (180 / Math.PI)) }))
    .sort((a, b) => a.angle - b.angle)

  return selector.equalizeSteps ? sorted.map((entry, i) => ({ id: entry.id, angle: (i * 360) / sorted.length })) : sorted
}

function resolveRotatorMatchIds(selector, resources, elapsedMs) {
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

function rotatorSegmentIndexAt(withAngle, direction, degreesPerSecond, elapsedMs) {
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

function rotatorSegmentStartElapsedMs(withAngle, direction, degreesPerSecond, segIndex) {
  if (degreesPerSecond <= 0) return 0
  const n = withAngle.length
  const sign = direction === 'cw' ? 1 : -1
  const rate = sign * degreesPerSecond
  const lap = Math.floor(segIndex / n)
  const idx = ((segIndex % n) + n) % n
  const startUnwoundAngle = lap * 360 + withAngle[idx].angle
  return (startUnwoundAngle / rate) * 1000
}

function rotatorCatchUpHits(selector, resources, prevSegIndex, elapsedMs) {
  const withAngle = rotatorSortedCandidates(selector, resources)
  const n = withAngle.length
  if (n === 0) return null
  const segIndex = rotatorSegmentIndexAt(withAngle, selector.direction, selector.degreesPerSecond, elapsedMs)
  const idsAtSegment = (seg) => {
    const idx = ((seg % n) + n) % n
    return withAngle.filter((entry) => entry.angle === withAngle[idx].angle).map((entry) => entry.id)
  }
  const hits = []
  const pushSegment = (seg) => {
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

function resolveSelector(selector, resources, elapsedMs = 0) {
  if (selector.type === 'nth') {
    const matched = sortMatches(resources.filter((r) => matchesOne(selector.of, r)))
    const offset = selector.offset ?? 0
    return matched.filter((_, i) => i >= offset && (i - offset) % selector.every === 0).map((r) => r.id)
  }
  if (selector.type === 'remaining') return []
  if (selector.type === 'rotator') return resolveRotatorMatchIds(selector, resources, elapsedMs)
  return resources.filter((r) => matchesOne(selector, r)).map((r) => r.id)
}

function resolveSelectorsInSequence(selectors, resources, elapsedMs = 0) {
  const matchedSoFar = new Set()
  const results = []
  for (const selector of selectors) {
    const matchIds =
      selector.type === 'remaining' ? resources.filter((r) => !matchedSoFar.has(r.id)).map((r) => r.id) : resolveSelector(selector, resources, elapsedMs)
    for (const id of matchIds) matchedSoFar.add(id)
    results.push(matchIds)
  }
  return results
}

export function buildRoomSelectorContext(room, devices, lights, positions, entertainmentServices = [], roomHeightM = undefined) {
  const deviceIds = new Set((room.children ?? []).filter((c) => c.rtype === 'device').map((c) => c.rid))
  const renderableLightIds = new Set(
    entertainmentServices.filter((s) => s.renderer && s.renderer_reference).map((s) => s.renderer_reference.rid),
  )
  const resolvePosition = (position) => {
    if (!position) return undefined
    const z = roomHeightM ? (position.z ?? 0) / roomHeightM : undefined
    return { x: position.x, y: position.y, z }
  }
  const resources = []
  for (const device of devices) {
    if (!deviceIds.has(device.id)) continue
    const position = positions.find((p) => p.deviceId === device.id)
    for (const service of device.services ?? []) {
      if (!SELECTABLE_RESOURCE_TYPES.has(service.rtype)) continue
      if (service.rtype === 'light') {
        const light = lights.find((l) => l.id === service.rid)
        const capabilities = new Set()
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

function sampleGradient(stops, t) {
  const sorted = [...stops].sort((a, b) => a.at - b.at)
  if (sorted.length === 0) return { r: 255, g: 255, b: 255 }
  if (t <= sorted[0].at) return sorted[0].color
  const last = sorted[sorted.length - 1]
  if (t >= last.at) return last.color
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i]
    const b = sorted[i + 1]
    if (t >= a.at && t <= b.at) {
      const f = (t - a.at) / (b.at - a.at)
      return {
        r: Math.round(a.color.r + (b.color.r - a.color.r) * f),
        g: Math.round(a.color.g + (b.color.g - a.color.g) * f),
        b: Math.round(a.color.b + (b.color.b - a.color.b) * f),
      }
    }
  }
  return last.color
}

const GRADIENT_STYLES = {
  linear: { apiMode: 'interpolated_palette', minColors: 3, maxColors: 3 },
  mirrored: { apiMode: 'interpolated_palette_mirrored', minColors: 3, maxColors: 3 },
  diffuse: { apiMode: 'interpolated_palette', minColors: 2, maxColors: 5 },
  segmented: { apiMode: 'segmented_palette', minColors: 2, maxColors: 5 },
  random: { apiMode: 'random_pixelated', minColors: 2, maxColors: 5 },
}

function compensateRandomPixelatedOrder(points, style) {
  if (style !== 'random') return points
  const result = [...points]
  const oddIndices = []
  for (let i = 1; i < result.length; i += 2) oddIndices.push(i)
  const oddValues = oddIndices.map((i) => result[i]).reverse()
  oddIndices.forEach((i, k) => {
    result[i] = oddValues[k]
  })
  return result
}

function lerpColor(a, b, f) {
  return {
    r: Math.round(a.r + (b.r - a.r) * f),
    g: Math.round(a.g + (b.g - a.g) * f),
    b: Math.round(a.b + (b.b - a.b) * f),
  }
}

function stableHash(input) {
  let h = 2166136261
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function colorLoopPhase(elapsedMs, everyMs, bounce) {
  if (!bounce) {
    const cyclePos = (elapsedMs % everyMs) / everyMs
    return { progress: cyclePos, towardEnd: true }
  }
  const period = everyMs * 2
  const cyclePos = elapsedMs % period
  if (cyclePos < everyMs) return { progress: cyclePos / everyMs, towardEnd: true }
  return { progress: (cyclePos - everyMs) / everyMs, towardEnd: false }
}

function clampGradientColors(colors, pointsCapable) {
  if (pointsCapable === undefined || colors.length <= pointsCapable) return colors
  return colors.slice(0, pointsCapable)
}

function rotateGradientColors(colors, elapsedMs, everyMs, bounce) {
  const n = colors.length
  if (n <= 1) return colors
  const step = Math.floor(elapsedMs / everyMs)
  let offset
  if (!bounce) {
    offset = step % n
  } else {
    const cycleLen = 2 * (n - 1)
    const pos = step % cycleLen
    offset = pos < n ? pos : cycleLen - pos
  }
  return [...colors.slice(offset), ...colors.slice(0, offset)]
}

function resolveEffect(effect, resources, elapsedMs = 0) {
  switch (effect.type) {
    case 'flat':
    case 'palette': {
      if (effect.colors.length === 0) return resources.map((r) => ({ id: r.id, color: { r: 255, g: 255, b: 255 }, brightness: 100, on: true }))
      return sortMatches(resources).map((r, i) => {
        const stop = effect.colors[i % effect.colors.length]
        return { id: r.id, color: stop.color, brightness: stop.brightness, on: true }
      })
    }
    case 'gradient':
      return resources.map((r) => ({
        id: r.id,
        color: sampleGradient(effect.stops, r.position?.[effect.axis] ?? 0.5),
        brightness: 100,
        on: true,
      }))
    case 'blink': {
      const on = Math.floor(elapsedMs / effect.everyMs) % 2 === 0
      if (effect.colors.length === 0) return resources.map((r) => ({ id: r.id, color: { r: 255, g: 255, b: 255 }, brightness: 100, on }))
      return sortMatches(resources).map((r, i) => {
        const stop = effect.colors[i % effect.colors.length]
        return { id: r.id, color: stop.color, brightness: stop.brightness, on }
      })
    }
    case 'pulse': {
      const cyclePos = (elapsedMs % effect.everyMs) / effect.everyMs
      const envelope = effect.fading ? (cyclePos < 0.5 ? cyclePos * 2 : (1 - cyclePos) * 2) : cyclePos < 0.5 ? 1 : 0
      if (effect.colors.length === 0) return resources.map((r) => ({ id: r.id, color: { r: 255, g: 255, b: 255 }, brightness: Math.round(envelope * 100), on: true }))
      return sortMatches(resources).map((r, i) => {
        const stop = effect.colors[i % effect.colors.length]
        return { id: r.id, color: stop.color, brightness: Math.round(envelope * stop.brightness), on: true }
      })
    }
    case 'alternating': {
      const phase = Math.floor(elapsedMs / effect.everyMs) % 2
      return resources.map((r) => ({
        id: r.id,
        color: phase === 0 ? effect.colorA : effect.colorB,
        brightness: (phase === 0 ? effect.brightnessA : effect.brightnessB) ?? 100,
        on: true,
      }))
    }
    case 'sparkle': {
      if (effect.colors.length === 0) return resources.map((r) => ({ id: r.id, color: { r: 255, g: 255, b: 255 }, brightness: 100, on: true }))
      const step = Math.floor(elapsedMs / (effect.everyMs ?? 500))
      return resources.map((r) => {
        const stop = effect.colors[stableHash(`${r.id}:${step}`) % effect.colors.length]
        return { id: r.id, color: stop.color, brightness: stop.brightness, on: true }
      })
    }
    case 'colorLoop': {
      const fallback = { color: { r: 255, g: 255, b: 255 }, brightness: 100 }
      const phase = colorLoopPhase(elapsedMs, effect.everyMs, effect.bounce ?? false)
      return sortMatches(resources).map((r, i) => {
        const startStop = effect.startColors.length > 0 ? effect.startColors[i % effect.startColors.length] : fallback
        const endStop = effect.endColors.length > 0 ? effect.endColors[i % effect.endColors.length] : fallback
        if (!effect.fading) {
          const stop = phase.towardEnd ? startStop : endStop
          return { id: r.id, color: stop.color, brightness: stop.brightness, on: true }
        }
        const f = phase.towardEnd ? phase.progress : 1 - phase.progress
        const color = lerpColor(startStop.color, endStop.color, f)
        const brightness = Math.round(startStop.brightness + (endStop.brightness - startStop.brightness) * f)
        return { id: r.id, color, brightness, on: true }
      })
    }
    case 'lightGradient': {
      const ordered = effect.reversed ? [...effect.colors].reverse() : effect.colors
      return resources
        .filter((r) => r.capabilities.has('gradient'))
        .map((r) => {
          const colors = clampGradientColors(ordered, r.gradientPointsCapable)
          const sendOrder = compensateRandomPixelatedOrder(colors, effect.style)
          return {
            id: r.id,
            color: colors[0] ?? { r: 255, g: 255, b: 255 },
            brightness: 100,
            on: true,
            gradientPoints: sendOrder.map((color) => ({ color })),
            gradientMode: GRADIENT_STYLES[effect.style].apiMode,
          }
        })
    }
    case 'gradientLoop': {
      const ordered = effect.reversed ? [...effect.colors].reverse() : effect.colors
      return resources
        .filter((r) => r.capabilities.has('gradient'))
        .map((r) => {
          const colors = clampGradientColors(ordered, r.gradientPointsCapable)
          const rotated = rotateGradientColors(colors, elapsedMs, effect.everyMs, effect.bounce ?? false)
          const sendOrder = compensateRandomPixelatedOrder(rotated, effect.style)
          return {
            id: r.id,
            color: rotated[0] ?? { r: 255, g: 255, b: 255 },
            brightness: 100,
            on: true,
            gradientPoints: sendOrder.map((color) => ({ color })),
            gradientMode: GRADIENT_STYLES[effect.style].apiMode,
          }
        })
    }
    default:
      return []
  }
}

function matchedIdsForField(selector, resources, field) {
  const matchIds = new Set(resolveSelector(selector, resources))
  return resources.filter((r) => matchIds.has(r.id) && r.resourceType === field).map((r) => r.id)
}

function evaluateModifier(modifier, resources) {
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
      const ids = matchedIdsForField(modifier.selector, resources, modifier.field)
      const average = getAveragedNumeric(ids)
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
      const ids = matchedIdsForField(modifier.selector, resources, modifier.field)
      const anyTrue = getAnyBinary(ids)
      if (anyTrue === null) return true
      return anyTrue === modifier.value
    }
    default:
      return true
  }
}

function evaluateModifiers(modifiers, resources) {
  if (!modifiers || modifiers.length === 0) return true
  const byType = new Map()
  for (const m of modifiers) {
    const group = byType.get(m.type)
    if (group) group.push(m)
    else byType.set(m.type, [m])
  }
  for (const group of byType.values()) {
    if (!group.some((m) => evaluateModifier(m, resources))) return false
  }
  return true
}

export function resolveSceneRules(rules, resources, elapsedMs = 0) {
  const byId = new Map()
  const safeRules = rules ?? []
  const matchLists = resolveSelectorsInSequence(
    safeRules.map((r) => r.selector),
    resources,
    elapsedMs,
  )
  safeRules.forEach((rule, i) => {
    if (!evaluateModifiers(rule.modifiers, resources)) return
    const matchIds = new Set(matchLists[i])
    const matchedLights = resources.filter((r) => matchIds.has(r.id) && r.resourceType === 'light')
    for (const action of resolveEffect(rule.effect, matchedLights, elapsedMs)) {
      byId.set(action.id, action)
    }
  })
  return [...byId.values()]
}

export function resolveSceneRulesTicked(rules, resources, elapsedMs, rotatorCursors) {
  const byId = new Map()
  const safeRules = rules ?? []
  const matchLists = resolveSelectorsInSequence(
    safeRules.map((r) => r.selector),
    resources,
    elapsedMs,
  )
  safeRules.forEach((rule, i) => {
    if (!evaluateModifiers(rule.modifiers, resources)) return
    if (rule.selector.type !== 'rotator') {
      const matchIds = new Set(matchLists[i])
      const matchedLights = resources.filter((r) => matchIds.has(r.id) && r.resourceType === 'light')
      for (const action of resolveEffect(rule.effect, matchedLights, elapsedMs)) byId.set(action.id, action)
      return
    }
    const caughtUp = rotatorCatchUpHits(rule.selector, resources, rotatorCursors.has(rule.id) ? rotatorCursors.get(rule.id) : null, elapsedMs)
    if (!caughtUp) return
    rotatorCursors.set(rule.id, caughtUp.segIndex)
    for (const hit of caughtUp.hits) {
      const resource = resources.find((r) => r.id === hit.id && r.resourceType === 'light')
      if (!resource) continue
      const localElapsedMs = elapsedMs - hit.turnStartElapsedMs
      for (const action of resolveEffect(rule.effect, [resource], localElapsedMs)) byId.set(action.id, action)
    }
  })
  return [...byId.values()]
}

export function applySceneBrightness(actions, sceneBrightness) {
  const factor = Math.min(100, Math.max(0, sceneBrightness)) / 100
  return actions.map((action) => ({ ...action, brightness: Math.min(100, Math.max(0, Math.round(action.brightness * factor))) }))
}

export function applyOverrides(baseline, overrides) {
  const byId = new Map(baseline.map((action) => [action.id, action]))
  for (const [id, override] of Object.entries(overrides ?? {})) {
    byId.set(id, { id, color: override.color, brightness: override.brightness, on: true })
  }
  return [...byId.values()]
}

function toLinear(srgb) {
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4
}

export function rgbToXy(r, g, b) {
  const rLinear = toLinear(r / 255)
  const gLinear = toLinear(g / 255)
  const bLinear = toLinear(b / 255)

  const X = rLinear * 0.664511 + gLinear * 0.154324 + bLinear * 0.162028
  const Y = rLinear * 0.283881 + gLinear * 0.668433 + bLinear * 0.047685
  const Z = rLinear * 0.000088 + gLinear * 0.07231 + bLinear * 0.986039

  const sum = X + Y + Z
  if (sum === 0) return [0, 0]
  return [X / sum, Y / sum]
}

function mirekToRgb(mirek) {
  const kelvin = 1_000_000 / mirek
  const temp = kelvin / 100

  const r = temp <= 66 ? 255 : 329.698727446 * (temp - 60) ** -0.1332047592
  const g = temp <= 66 ? 99.4708025861 * Math.log(temp) - 161.1195681661 : 288.1221695283 * (temp - 60) ** -0.0755148492
  const b = temp >= 66 ? 255 : temp <= 19 ? 0 : 138.5177312231 * Math.log(temp - 10) - 305.0447927307

  const clamp8 = (v) => Math.max(0, Math.min(255, Math.round(v)))
  return [clamp8(r), clamp8(g), clamp8(b)]
}

const DEFAULT_CT_MIN = 153
const DEFAULT_CT_MAX = 500

export function rgbToApproximateMirek(r, g, b, min = DEFAULT_CT_MIN, max = DEFAULT_CT_MAX) {
  let best = min
  let bestDistance = Infinity
  for (let mirek = min; mirek <= max; mirek++) {
    const [cr, cg, cb] = mirekToRgb(mirek)
    const distance = (cr - r) ** 2 + (cg - g) ** 2 + (cb - b) ** 2
    if (distance < bestDistance) {
      bestDistance = distance
      best = mirek
    }
  }
  return best
}

export function speedToTickIntervalMs(speed) {
  const clamped = Math.min(1, Math.max(0, speed))
  const SLOW_MS = 2000
  const FAST_MS = 150
  return Math.round(SLOW_MS + (FAST_MS - SLOW_MS) * clamped)
}
