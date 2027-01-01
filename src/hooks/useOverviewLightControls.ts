import type { Dispatch, SetStateAction } from 'react'
import { setLightColorTempV2, setLightColorV2, setLightDimmingV2, setLightFunction, setLightGradient, setLightPowerup, setLightPowerV2, renameDevice, setGroupedLightPower, setGroupedLightDimmingV2, getV2Resource, type BridgeSource } from '../lib/bridgeSource'
import type { Device } from '../api/hueBridge'
import type { Room } from '../api/hueRooms'
import { hueSatToRgb, rgbToXy } from '../lib/sceneColor'
import { releaseLightsForChange, releaseLightsThrottled } from '../lib/releaseLights'
import type { GradientPoint } from '../hooks/useLightExtras'
import type { V2Contact, V2GroupedLight, V2Light, V2LightLevel, V2Motion, V2Temperature } from '../lib/overviewTypes'

export function useOverviewLightControls(
  source: BridgeSource,
  globalGroupedLightId: string | undefined,
  lightIdsByGroupedLightId: Map<string, string[]>,
  groupedLightIdByBridgeRoomId: Map<string, string>,
  setGroupedLights: Dispatch<SetStateAction<V2GroupedLight[] | null>>,
  setLights: Dispatch<SetStateAction<V2Light[] | null>>,
  setMotionSensors: Dispatch<SetStateAction<V2Motion[] | null>>,
  setTemperatures: Dispatch<SetStateAction<V2Temperature[] | null>>,
  setLightLevelSensors: Dispatch<SetStateAction<V2LightLevel[] | null>>,
  setContactSensors: Dispatch<SetStateAction<V2Contact[] | null>>,
  setDevices: Dispatch<SetStateAction<Device[] | null>>,
  lights: V2Light[] | null,
  onLightsReleased: () => void,
) {
  const releaseLight = async (lightId: string) => {
    if (await releaseLightsThrottled(source, lightId, [lightId])) onLightsReleased()
  }

  const handleToggleGroupedLightPower = async (groupedLightId: string, on: boolean) => {
    await setGroupedLightPower(source, groupedLightId, on)
    setGroupedLights((prev) => {
      const list = prev ?? []
      return groupedLightId === globalGroupedLightId
        ? list.map((g) => ({ ...g, on: { on } }))
        : list.map((g) => (g.id === groupedLightId ? { ...g, on: { on } } : g))
    })
    setLights((prev) => {
      if (!prev) return prev
      const affected =
        groupedLightId === globalGroupedLightId
          ? new Set(prev.map((l) => l.id))
          : new Set(lightIdsByGroupedLightId.get(groupedLightId) ?? [])
      return prev.map((l) => (affected.has(l.id) ? { ...l, on: { on } } : l))
    })
  }

  const handleToggleDevicePower = async (lightId: string, on: boolean) => {
    await releaseLightsForChange(source, [lightId])
    onLightsReleased()
    await setLightPowerV2(source, lightId, on)
    setLights((prev) => (prev ? prev.map((l) => (l.id === lightId ? { ...l, on: { on } } : l)) : prev))
  }

  const handleToggleDeviceSensor = async (
    refs: { id: string; rtype: 'motion' | 'temperature' | 'light_level' | 'contact' }[],
    on: boolean,
  ) => {
    await Promise.all(refs.map((ref) => getV2Resource(source, `${ref.rtype}/${ref.id}`, { method: 'PUT', body: { enabled: on } })))
    const ids = new Set(refs.map((ref) => ref.id))
    setMotionSensors((prev) => (prev ? prev.map((m) => (ids.has(m.id) ? { ...m, enabled: on } : m)) : prev))
    setTemperatures((prev) => (prev ? prev.map((t) => (ids.has(t.id) ? { ...t, enabled: on } : t)) : prev))
    setLightLevelSensors((prev) => (prev ? prev.map((l) => (ids.has(l.id) ? { ...l, enabled: on } : l)) : prev))
    setContactSensors((prev) => (prev ? prev.map((c) => (ids.has(c.id) ? { ...c, enabled: on } : c)) : prev))
  }

  const handleSetDeviceBrightness = async (lightId: string, brightness: number) => {
    await releaseLight(lightId)
    await setLightDimmingV2(source, lightId, brightness)
    setLights((prev) => (prev ? prev.map((l) => (l.id === lightId ? { ...l, dimming: { brightness } } : l)) : prev))
  }

  const handleSetDeviceColor = async (lightId: string, hue: number, sat: number) => {
    const [r, g, b] = hueSatToRgb(hue, sat)
    const [x, y] = rgbToXy(r, g, b)
    await releaseLight(lightId)
    await setLightColorV2(source, lightId, { x, y })
    setLights((prev) =>
      prev
        ? prev.map((l) =>
            l.id === lightId
              ? {
                  ...l,
                  color: { xy: { x, y } },
                  color_temperature: { ...l.color_temperature, mirek: l.color_temperature?.mirek ?? 366, mirek_valid: false },
                }
              : l,
          )
        : prev,
    )
  }

  const handleSetDeviceColorTemp = async (lightId: string, mirek: number) => {
    await releaseLight(lightId)
    await setLightColorTempV2(source, lightId, mirek)
    setLights((prev) =>
      prev
        ? prev.map((l) =>
            l.id === lightId ? { ...l, color_temperature: { ...l.color_temperature, mirek, mirek_valid: true } } : l,
          )
        : prev,
    )
  }

  const handleSetDeviceFunction = async (lightId: string, fn: string) => {
    await setLightFunction(source, lightId, fn)
    setLights((prev) =>
      prev ? prev.map((l) => (l.id === lightId ? { ...l, metadata: { ...l.metadata, function: fn } } : l)) : prev,
    )
  }

  const handleSetDevicePowerup = async (lightId: string, powerup: Record<string, unknown>) => {
    await setLightPowerup(source, lightId, powerup)
    const preset = typeof powerup.preset === 'string' ? powerup.preset : undefined
    setLights((prev) =>
      prev ? prev.map((l) => (l.id === lightId ? { ...l, powerup: preset ? { preset } : l.powerup } : l)) : prev,
    )
  }

  const handleSetDeviceGradient = async (lightId: string, points: GradientPoint[], mode: string) => {
    await releaseLight(lightId)
    await setLightGradient(source, lightId, points, mode)
    setLights((prev) =>
      prev ? prev.map((l) => (l.id === lightId ? { ...l, gradient: { ...l.gradient, points, mode } } : l)) : prev,
    )
  }

  const handleRenameDevice = async (deviceId: string, name: string) => {
    await renameDevice(source, deviceId, name)
    setDevices((prev) => (prev ? prev.map((d) => (d.id === deviceId ? { ...d, metadata: { ...d.metadata, name } } : d)) : prev))
  }

  const handleSetGroupedLightBrightness = async (groupedLightId: string, brightness: number) => {
    const bridgeRoomId = [...groupedLightIdByBridgeRoomId].find(([, id]) => id === groupedLightId)?.[0]
    const released = groupedLightId === globalGroupedLightId
      ? await releaseLightsThrottled(source, groupedLightId, (lights ?? []).map((l) => l.id), { everyTarget: true })
      : await releaseLightsThrottled(source, groupedLightId, lightIdsByGroupedLightId.get(groupedLightId) ?? [], { targetId: bridgeRoomId })
    if (released) onLightsReleased()
    await setGroupedLightDimmingV2(source, groupedLightId, brightness)
    setGroupedLights((prev) => {
      const list = prev ?? []
      return groupedLightId === globalGroupedLightId
        ? list.map((g) => ({ ...g, dimming: { brightness } }))
        : list.map((g) => (g.id === groupedLightId ? { ...g, dimming: { brightness } } : g))
    })
  }

  const handleTogglePower = async (room: Room, on: boolean) => {
    const groupedLightId = room.bridgeRoomId ? groupedLightIdByBridgeRoomId.get(room.bridgeRoomId) : undefined
    if (!groupedLightId) throw new Error('This room has no bridge group to control yet.')
    await handleToggleGroupedLightPower(groupedLightId, on)
  }

  const handleToggleGlobalPower = async (on: boolean) => {
    if (!globalGroupedLightId) throw new Error('The bridge has no home group to control yet.')
    await handleToggleGroupedLightPower(globalGroupedLightId, on)
  }

  return {
    handleToggleGroupedLightPower,
    handleToggleDevicePower,
    handleToggleDeviceSensor,
    handleSetDeviceBrightness,
    handleSetDeviceColor,
    handleSetDeviceColorTemp,
    handleSetDeviceFunction,
    handleSetDevicePowerup,
    handleSetDeviceGradient,
    handleRenameDevice,
    handleSetGroupedLightBrightness,
    handleTogglePower,
    handleToggleGlobalPower,
  }
}
