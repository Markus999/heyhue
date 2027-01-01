import { resolveEffect, type Effect, type RgbColor, type ResolvedLightAction } from './sceneEffects'
import { buildRoomSelectorContext, resolveSelectorsInSequence, rotatorCatchUpHits, type Selector, type SelectorResource } from './sceneSelectors'
import { evaluateModifiers, type GetSensorAny, type GetSensorAverage, type Modifier } from './sceneModifiers'
import { rgbToApproximateMirek, rgbToXy } from './sceneColor'
import {
  getV2Resource,
  type BridgeEntertainmentService,
  type BridgeGroup,
  type BridgeLightRef,
  type BridgeSource,
  type Device,
} from './bridgeSource'
import { getSceneOverride } from '../api/hueHeyHueScenes'
import type { DevicePosition } from '../api/hueDevicePositions'

export interface SceneRule {
  id: string
  selector: Selector
  modifiers?: Modifier[]
  effect: Effect
}

export interface SceneContent {
  rules: SceneRule[]
  speed?: number
  autoDynamic?: boolean
  brightness?: number
  streamingMode?: 'dtls' | 'rest'
}

export function parseSceneContent(content: unknown): SceneContent {
  const c = content as { rules?: unknown; speed?: unknown; autoDynamic?: unknown; brightness?: unknown; streamingMode?: unknown } | undefined
  return {
    rules: Array.isArray(c?.rules) ? (c.rules as SceneRule[]) : [],
    speed: typeof c?.speed === 'number' ? c.speed : undefined,
    autoDynamic: typeof c?.autoDynamic === 'boolean' ? c.autoDynamic : false,
    brightness: typeof c?.brightness === 'number' ? c.brightness : undefined,
    streamingMode: c?.streamingMode === 'dtls' || c?.streamingMode === 'rest' ? c.streamingMode : undefined,
  }
}

export function speedToTickIntervalMs(speed: number): number {
  const clamped = Math.min(1, Math.max(0, speed))
  const SLOW_MS = 2000
  const FAST_MS = 150
  return Math.round(SLOW_MS + (FAST_MS - SLOW_MS) * clamped)
}

export function resolveSceneRules(
  rules: SceneRule[],
  resources: SelectorResource[],
  elapsedMs = 0,
  getSensorAverage?: GetSensorAverage,
  getSensorAny?: GetSensorAny,
): ResolvedLightAction[] {
  const byId = new Map<string, ResolvedLightAction>()
  const matchLists = resolveSelectorsInSequence(
    rules.map((r) => r.selector),
    resources,
    elapsedMs,
  )
  rules.forEach((rule, i) => {
    if (!evaluateModifiers(rule.modifiers, resources, getSensorAverage, getSensorAny)) return
    const matchIds = new Set(matchLists[i])
    const matchedLights = resources.filter((r) => matchIds.has(r.id) && r.resourceType === 'light')
    for (const action of resolveEffect(rule.effect, matchedLights, elapsedMs)) {
      byId.set(action.id, action)
    }
  })
  return [...byId.values()]
}

export function resolveSceneRulesTicked(
  rules: SceneRule[],
  resources: SelectorResource[],
  elapsedMs: number,
  rotatorCursors: Map<string, number>,
  getSensorAverage?: GetSensorAverage,
  getSensorAny?: GetSensorAny,
): ResolvedLightAction[] {
  const byId = new Map<string, ResolvedLightAction>()
  const matchLists = resolveSelectorsInSequence(
    rules.map((r) => r.selector),
    resources,
    elapsedMs,
  )
  rules.forEach((rule, i) => {
    if (!evaluateModifiers(rule.modifiers, resources, getSensorAverage, getSensorAny)) return
    if (rule.selector.type !== 'rotator') {
      const matchIds = new Set(matchLists[i])
      const matchedLights = resources.filter((r) => matchIds.has(r.id) && r.resourceType === 'light')
      for (const action of resolveEffect(rule.effect, matchedLights, elapsedMs)) byId.set(action.id, action)
      return
    }
    const caughtUp = rotatorCatchUpHits(rule.selector, resources, rotatorCursors.get(rule.id) ?? null, elapsedMs)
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

export function applySceneBrightness(actions: ResolvedLightAction[], sceneBrightness: number): ResolvedLightAction[] {
  const factor = Math.min(100, Math.max(0, sceneBrightness)) / 100
  return actions.map((action) => ({ ...action, brightness: Math.min(100, Math.max(0, Math.round(action.brightness * factor))) }))
}

export function applyOverrides(
  baseline: ResolvedLightAction[],
  overrides: Record<string, { color: RgbColor; brightness: number }>,
): ResolvedLightAction[] {
  const byId = new Map(baseline.map((action) => [action.id, action]))
  for (const [id, override] of Object.entries(overrides)) {
    byId.set(id, { id, color: override.color, brightness: override.brightness, on: true })
  }
  return [...byId.values()]
}

export interface ApplyNativeSceneOnceInput {
  source: BridgeSource
  sceneId: string
  rules: SceneRule[]
  sceneBrightness?: number
  group: BridgeGroup
  devices: Device[]
  lights: BridgeLightRef[]
  positions: DevicePosition[]
  entertainmentServices: BridgeEntertainmentService[]
  roomHeightM?: number
}

export async function applyNativeSceneOnce(input: ApplyNativeSceneOnceInput): Promise<string[]> {
  const { source, sceneId, rules, sceneBrightness = 100, group, devices, lights, positions, entertainmentServices, roomHeightM } = input
  const context = buildRoomSelectorContext(group, devices, lights, positions, entertainmentServices, roomHeightM)
  const baseline = applySceneBrightness(resolveSceneRules(rules, context), sceneBrightness)
  const overrides = await getSceneOverride(sceneId, group.id)
  const actions = applyOverrides(baseline, overrides)
  const capabilitiesById = new Map(context.map((r) => [r.id, r.capabilities]))
  await Promise.all(
    actions.map((action) => {
      const capabilities = capabilitiesById.get(action.id)
      const body: Record<string, unknown> = { on: { on: action.on ?? true } }
      if (capabilities?.has('dimming')) body.dimming = { brightness: action.brightness }
      if (action.gradientPoints) {
        body.gradient = {
          points: action.gradientPoints.map((p) => {
            const [px, py] = rgbToXy(p.color.r, p.color.g, p.color.b)
            return { color: { xy: { x: px, y: py } } }
          }),
          mode: action.gradientMode,
        }
      } else if (capabilities?.has('color')) {
        const [x, y] = rgbToXy(action.color.r, action.color.g, action.color.b)
        body.color = { xy: { x, y } }
      } else if (capabilities?.has('colorTemperature')) {
        body.color_temperature = { mirek: rgbToApproximateMirek(action.color.r, action.color.g, action.color.b) }
      }
      return getV2Resource(source, `light/${action.id}`, { method: 'PUT', body })
    }),
  )
  return actions.map((a) => a.id)
}
