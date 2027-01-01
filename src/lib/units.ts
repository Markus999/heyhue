import type { UnitSystem } from './storage'

export type { UnitSystem }

const METERS_PER_FOOT = 0.3048
const M2_PER_FT2 = METERS_PER_FOOT * METERS_PER_FOOT

export function lengthUnitLabel(unitSystem: UnitSystem): string {
  return unitSystem === 'imperial' ? 'ft' : 'm'
}

export function areaUnitLabel(unitSystem: UnitSystem): string {
  return unitSystem === 'imperial' ? 'ft²' : 'm²'
}

export function metersToDisplayValue(meters: number, unitSystem: UnitSystem): number {
  return unitSystem === 'imperial' ? meters / METERS_PER_FOOT : meters
}

export function displayValueToMeters(value: number, unitSystem: UnitSystem): number {
  return unitSystem === 'imperial' ? value * METERS_PER_FOOT : value
}

export function areaM2ToDisplayValue(areaM2: number, unitSystem: UnitSystem): number {
  return unitSystem === 'imperial' ? areaM2 / M2_PER_FT2 : areaM2
}

export function formatLength(meters: number, unitSystem: UnitSystem, decimals = 2): string {
  return `${metersToDisplayValue(meters, unitSystem).toFixed(decimals)}${lengthUnitLabel(unitSystem)}`
}

export function formatArea(areaM2: number, unitSystem: UnitSystem, decimals = 1): string {
  return `${areaM2ToDisplayValue(areaM2, unitSystem).toFixed(decimals)}${areaUnitLabel(unitSystem)}`
}

export function metersStringToInputValue(metersStr: string, unitSystem: UnitSystem): string {
  if (unitSystem === 'metric' || metersStr.trim() === '') return metersStr
  const meters = Number(metersStr)
  if (!Number.isFinite(meters)) return metersStr
  return String(Math.round(metersToDisplayValue(meters, unitSystem) * 100) / 100)
}

export function inputValueToMetersString(inputValue: string, unitSystem: UnitSystem): string {
  if (unitSystem === 'metric' || inputValue.trim() === '') return inputValue
  const display = Number(inputValue)
  if (!Number.isFinite(display)) return inputValue
  return String(displayValueToMeters(display, unitSystem))
}

export function temperatureUnitLabel(unitSystem: UnitSystem): string {
  return unitSystem === 'imperial' ? '°F' : '°C'
}

export function celsiusToDisplayValue(celsius: number, unitSystem: UnitSystem): number {
  return unitSystem === 'imperial' ? (celsius * 9) / 5 + 32 : celsius
}

export function displayValueToCelsius(value: number, unitSystem: UnitSystem): number {
  return unitSystem === 'imperial' ? ((value - 32) * 5) / 9 : value
}

export function celsiusStringToInputValue(celsiusStr: string, unitSystem: UnitSystem): string {
  if (unitSystem === 'metric' || celsiusStr.trim() === '') return celsiusStr
  const celsius = Number(celsiusStr)
  if (!Number.isFinite(celsius)) return celsiusStr
  return String(Math.round(celsiusToDisplayValue(celsius, unitSystem) * 10) / 10)
}

export function inputValueToCelsiusString(inputValue: string, unitSystem: UnitSystem): string {
  if (unitSystem === 'metric' || inputValue.trim() === '') return inputValue
  const display = Number(inputValue)
  if (!Number.isFinite(display)) return inputValue
  return String(displayValueToCelsius(display, unitSystem))
}

const IMPERIAL_RULER_TICK_FEET = [0.5, 1, 2, 5, 10, 25, 50, 100, 250, 500]
export const IMPERIAL_RULER_TICK_METERS = IMPERIAL_RULER_TICK_FEET.map((ft) => ft * METERS_PER_FOOT)
