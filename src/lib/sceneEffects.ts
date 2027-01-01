import { sortMatches, type SelectorResource } from './sceneSelectors'
import { compensateRandomPixelatedOrder, GRADIENT_STYLES, type GradientStyle } from './gradientStyles'

export interface RgbColor {
  r: number
  g: number
  b: number
}

export interface ColorStop {
  color: RgbColor
  brightness: number
}

export type Effect =
  | { type: 'flat'; colors: ColorStop[] }
  | { type: 'gradient'; axis: 'x' | 'y' | 'z'; stops: { at: number; color: RgbColor }[] }
  | { type: 'blink'; colors: ColorStop[]; everyMs: number }
  | { type: 'alternating'; colorA: RgbColor; brightnessA?: number; colorB: RgbColor; brightnessB?: number; everyMs: number }
  | { type: 'palette'; colors: ColorStop[] }
  | { type: 'sparkle'; colors: ColorStop[]; everyMs?: number }
  | {
      type: 'colorLoop'
      startColors: ColorStop[]
      endColors: ColorStop[]
      everyMs: number
      fading: boolean
      bounce?: boolean
    }
  | { type: 'gradientLoop'; colors: RgbColor[]; style: GradientStyle; reversed?: boolean; everyMs: number; bounce?: boolean }
  | { type: 'lightGradient'; colors: RgbColor[]; style: GradientStyle; reversed?: boolean }
  | { type: 'pulse'; colors: ColorStop[]; everyMs: number; fading: boolean }

export const DYNAMIC_EFFECT_TYPES: ReadonlySet<Effect['type']> = new Set(['blink', 'alternating', 'sparkle', 'colorLoop', 'gradientLoop', 'pulse'])

export function isDynamicEffect(effect: Effect): boolean {
  return DYNAMIC_EFFECT_TYPES.has(effect.type)
}

export interface ResolvedLightAction {
  id: string
  color: RgbColor
  brightness: number
  on?: boolean
  gradientPoints?: { color: RgbColor }[]
  gradientMode?: string
}

function sampleGradient(stops: { at: number; color: RgbColor }[], t: number): RgbColor {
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

export function lerpColor(a: RgbColor, b: RgbColor, f: number): RgbColor {
  return {
    r: Math.round(a.r + (b.r - a.r) * f),
    g: Math.round(a.g + (b.g - a.g) * f),
    b: Math.round(a.b + (b.b - a.b) * f),
  }
}

function stableHash(input: string): number {
  let h = 2166136261
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function colorLoopPhase(elapsedMs: number, everyMs: number, bounce: boolean): { progress: number; towardEnd: boolean } {
  if (!bounce) {
    const cyclePos = (elapsedMs % everyMs) / everyMs
    return { progress: cyclePos, towardEnd: true }
  }
  const period = everyMs * 2
  const cyclePos = elapsedMs % period
  if (cyclePos < everyMs) return { progress: cyclePos / everyMs, towardEnd: true }
  return { progress: (cyclePos - everyMs) / everyMs, towardEnd: false }
}

function clampGradientColors(colors: RgbColor[], pointsCapable: number | undefined): RgbColor[] {
  if (pointsCapable === undefined || colors.length <= pointsCapable) return colors
  return colors.slice(0, pointsCapable)
}

export function rotateGradientColors(colors: RgbColor[], elapsedMs: number, everyMs: number, bounce: boolean): RgbColor[] {
  const n = colors.length
  if (n <= 1) return colors
  const step = Math.floor(elapsedMs / everyMs)
  let offset: number
  if (!bounce) {
    offset = step % n
  } else {
    const cycleLen = 2 * (n - 1)
    const pos = step % cycleLen
    offset = pos < n ? pos : cycleLen - pos
  }
  return [...colors.slice(offset), ...colors.slice(0, offset)]
}

export function resolveEffect(effect: Effect, resources: SelectorResource[], elapsedMs = 0): ResolvedLightAction[] {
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
      const fallback: ColorStop = { color: { r: 255, g: 255, b: 255 }, brightness: 100 }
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
  }
}
