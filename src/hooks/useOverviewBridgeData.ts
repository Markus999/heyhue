import { useEffect, useMemo, useRef, useState } from 'react'
import type { Device } from '../api/hueBridge'
import { SERVER_URL } from '../api/hueRemote'
import { withPairingToken } from '../lib/pairingAuth'
import { getBridgeEntertainmentConfigurations, getV2Resource, type BridgeScene, type BridgeSource } from '../lib/bridgeSource'
import { categorize } from '../lib/deviceCategory'
import { reconcileSceneFamilies, type SceneFamily } from '../api/hueSceneFamilies'
import type { StreamEntry } from '../hooks/useEventStream'
import { LIGHT_EVENT_DEBOUNCE_MS, touchesLightPower, touchesZigbeeConnectivity } from '../hooks/usePowerRefreshTrigger'
import {
  averageRgb,
  compositeOver,
  displayRgbForLight,
  mirekToRgb,
  readableTextColor,
  rgbaToCss,
  rgbToCss,
  rgbToHueSat,
  xyToRgb,
} from '../lib/sceneColor'
import { musicSyncEngine } from '../lib/musicSyncEngine'
import type { GradientInfo } from '../hooks/useLightExtras'
import {
  BRIDGE_RESOURCE_TYPES,
  type BridgeRoom,
  type RoomBackground,
  type RoomDevice,
  type V2AnyResource,
  type V2Bridge,
  type V2BridgeHome,
  type V2Contact,
  type V2GroupedLight,
  type V2Light,
  type V2LightLevel,
  type V2Motion,
  type V2ResourceRef,
  type V2Temperature,
  type V2ZigbeeConnectivity,
} from '../lib/overviewTypes'

export function useOverviewBridgeData(source: BridgeSource, streamEntries: StreamEntry[], setError: (message: string | null) => void) {
  const [bridgeRooms, setBridgeRooms] = useState<BridgeRoom[] | null>(null)
  const [bridgeHome, setBridgeHome] = useState<V2BridgeHome[] | null>(null)
  const [devices, setDevices] = useState<Device[] | null>(null)
  const [lights, setLights] = useState<V2Light[] | null>(null)
  const [groupedLights, setGroupedLights] = useState<V2GroupedLight[] | null>(null)
  const [scenes, setScenes] = useState<BridgeScene[] | null>(null)
  const [sceneFamilies, setSceneFamilies] = useState<SceneFamily[]>([])
  const [temperatures, setTemperatures] = useState<V2Temperature[] | null>(null)
  const [motionSensors, setMotionSensors] = useState<V2Motion[] | null>(null)
  const [lightLevelSensors, setLightLevelSensors] = useState<V2LightLevel[] | null>(null)
  const [contactSensors, setContactSensors] = useState<V2Contact[] | null>(null)
  const [zigbeeConnectivity, setZigbeeConnectivity] = useState<V2ZigbeeConnectivity[] | null>(null)
  const [currentBridgeId, setCurrentBridgeId] = useState<string | null | undefined>(undefined)
  const [loading, setLoading] = useState(true)
  const [musicAreaLightIds, setMusicAreaLightIds] = useState<Set<string>>(new Set())
  useEffect(() => {
    let cancelled = false
    getBridgeEntertainmentConfigurations(source)
      .then((configs) => {
        if (cancelled) return
        const ids = configs
          .filter((c) => c.configuration_type === 'music')
          .flatMap((c) => c.light_services ?? [])
          .map((s) => s.rid)
        setMusicAreaLightIds(new Set(ids))
      })
      .catch(() => {
      })
    return () => {
      cancelled = true
    }
  }, [source])

  const refetchBridgeRooms = () => getV2Resource(source, 'room').then((r) => setBridgeRooms(r as BridgeRoom[]))

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      setLoading(true)
      try {
        const all = (await getV2Resource(source, '')) as V2AnyResource[]
        if (cancelled) return
        const byType = <T,>(type: (typeof BRIDGE_RESOURCE_TYPES)[number]) =>
          all.filter((item) => item.type === type) as unknown as T[]
        const bridgeId = byType<V2Bridge>('bridge')[0]?.bridge_id?.toUpperCase() ?? null
        setCurrentBridgeId(bridgeId)
        setBridgeHome(byType<V2BridgeHome>('bridge_home'))
        setBridgeRooms(byType<BridgeRoom>('room'))
        setDevices(byType<Device>('device'))
        setLights(byType<V2Light>('light'))
        setGroupedLights(byType<V2GroupedLight>('grouped_light'))
        const fetchedScenes = byType<BridgeScene>('scene')
        setScenes(fetchedScenes)
        void reconcileSceneFamilies(fetchedScenes.map((s) => ({ id: s.id, name: s.metadata?.name ?? s.id }))).then(
          (families) => {
            if (!cancelled) setSceneFamilies(families)
          },
        )
        setTemperatures(byType<V2Temperature>('temperature'))
        setMotionSensors(byType<V2Motion>('motion'))
        setLightLevelSensors(byType<V2LightLevel>('light_level'))
        setContactSensors(byType<V2Contact>('contact'))
        setZigbeeConnectivity(byType<V2ZigbeeConnectivity>('zigbee_connectivity'))
        setError(null)
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load bridge rooms/devices.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [source, setError])

  const unreachableDeviceIds = useMemo(() => {
    const set = new Set<string>()
    for (const zc of zigbeeConnectivity ?? []) {
      if (zc.owner?.rid && zc.status !== 'connected') set.add(zc.owner.rid)
    }
    return set
  }, [zigbeeConnectivity])

  const sensorCapabilitiesByDeviceId = useMemo(() => {
    const map = new Map<string, { refs: { id: string; rtype: 'motion' | 'temperature' | 'light_level' | 'contact' }[]; enabled: boolean }>()
    const addAll = (
      list: { id: string; owner?: V2ResourceRef; enabled?: boolean }[] | null,
      rtype: 'motion' | 'temperature' | 'light_level' | 'contact',
    ) => {
      for (const item of list ?? []) {
        if (!item.owner?.rid) continue
        const existing = map.get(item.owner.rid) ?? { refs: [], enabled: false }
        existing.refs.push({ id: item.id, rtype })
        if (item.enabled) existing.enabled = true
        map.set(item.owner.rid, existing)
      }
    }
    addAll(motionSensors, 'motion')
    addAll(temperatures, 'temperature')
    addAll(lightLevelSensors, 'light_level')
    addAll(contactSensors, 'contact')
    return map
  }, [motionSensors, temperatures, lightLevelSensors, contactSensors])

  const devicesByBridgeRoomId = useMemo(() => {
    const map = new Map<string, RoomDevice[]>()
    if (!bridgeRooms || !devices || !lights) return map
    const deviceById = new Map(devices.map((d) => [d.id, d]))
    const lightById = new Map(lights.map((l) => [l.id, l]))
    for (const bridgeRoom of bridgeRooms) {
      const list: RoomDevice[] = []
      for (const child of bridgeRoom.children ?? []) {
        if (child.rtype !== 'device') continue
        const device = deviceById.get(child.rid)
        if (!device) continue
        const lightService = device.services?.find((s) => s.rtype === 'light')
        const light = lightService ? lightById.get(lightService.rid) : undefined
        const category = categorize(device)
        const sensorEnabled = sensorCapabilitiesByDeviceId.get(device.id)?.enabled ?? null
        const displayRgb: [number, number, number] | null =
          category === 'switches'
            ? [255, 255, 255]
            : category === 'sensors'
              ? sensorEnabled
                ? [255, 255, 255]
                : [0, 0, 0]
              : displayRgbForLight(light)
        const color = displayRgb ? rgbToCss(displayRgb) : null
        const hueSat = light?.color ? rgbToHueSat(...xyToRgb(light.color.xy.x, light.color.xy.y)) : null
        const ctSchema = light?.color_temperature?.mirek_schema
        const isLightStrip =
          device.metadata?.archetype === 'hue_lightstrip' || /strip/i.test(device.product_data?.product_name ?? '')
        const isWallWasher = device.metadata?.archetype === 'hue_play_wallwasher'
        const gradientInfo: GradientInfo | undefined = light?.gradient
          ? {
              pointsCapable: light.gradient.points_capable ?? 5,
              modeValues: light.gradient.mode_values ?? ['interpolated_palette'],
              points: light.gradient.points ?? [],
              mode: light.gradient.mode ?? 'interpolated_palette',
            }
          : undefined
        list.push({
          id: device.id,
          name: device.metadata?.name ?? device.id,
          category,
          color,
          textColor: displayRgb ? readableTextColor(displayRgb) : null,
          lightId: lightService?.rid ?? null,
          on: light?.on?.on ?? null,
          brightness: light?.dimming?.brightness ?? null,
          hue: hueSat?.hue ?? 0,
          sat: hueSat?.sat ?? 254,
          mirek: light?.color_temperature?.mirek ?? 366,
          mirekValid: light?.color_temperature?.mirek_valid ?? false,
          ctRange: ctSchema ? { min: ctSchema.mirek_minimum, max: ctSchema.mirek_maximum } : undefined,
          function: light?.metadata?.function,
          powerupPreset: light?.powerup?.preset,
          reachable: !unreachableDeviceIds.has(device.id),
          sensorToggleRefs: sensorCapabilitiesByDeviceId.get(device.id)?.refs ?? null,
          sensorEnabled,
          isLightStrip,
          isWallWasher,
          gradientInfo,
        })
      }
      map.set(bridgeRoom.id, list)
    }
    return map
  }, [bridgeRooms, devices, lights, unreachableDeviceIds, sensorCapabilitiesByDeviceId])

  const roomAverageColorByBridgeRoomId = useMemo(() => {
    const map = new Map<string, RoomBackground | null>()
    if (!bridgeRooms || !devices || !lights) return map
    const deviceById = new Map(devices.map((d) => [d.id, d]))
    const lightById = new Map(lights.map((l) => [l.id, l]))
    const pageBgMatch = /(\d+),\s*(\d+),\s*(\d+)/.exec(getComputedStyle(document.documentElement).backgroundColor)
    const pageBgRgb: [number, number, number] = pageBgMatch
      ? [Number(pageBgMatch[1]), Number(pageBgMatch[2]), Number(pageBgMatch[3])]
      : [255, 255, 255]
    for (const bridgeRoom of bridgeRooms) {
      const onRgbsAny: [number, number, number][] = []
      const onBrightnessAny: number[] = []
      const onRgbsReachable: [number, number, number][] = []
      const onBrightnessReachable: number[] = []
      let hasOnWithoutColor = false
      for (const child of bridgeRoom.children ?? []) {
        if (child.rtype !== 'device') continue
        const device = deviceById.get(child.rid)
        if (!device) continue
        const lightService = device.services?.find((s) => s.rtype === 'light')
        const light = lightService ? lightById.get(lightService.rid) : undefined
        if (!light || light.on?.on !== true) continue
        let rgb: [number, number, number]
        if (light.color) rgb = xyToRgb(light.color.xy.x, light.color.xy.y)
        else if (typeof light.color_temperature?.mirek === 'number') rgb = mirekToRgb(light.color_temperature.mirek)
        else {
          hasOnWithoutColor = true
          continue
        }
        const brightness = light.dimming?.brightness ?? 100
        onRgbsAny.push(rgb)
        onBrightnessAny.push(brightness)
        if (!unreachableDeviceIds.has(device.id)) {
          onRgbsReachable.push(rgb)
          onBrightnessReachable.push(brightness)
        }
      }
      const onRgbs = onRgbsReachable.length > 0 ? onRgbsReachable : onRgbsAny
      const onBrightness = onBrightnessReachable.length > 0 ? onBrightnessReachable : onBrightnessAny
      if (onRgbs.length === 0) {
        map.set(bridgeRoom.id, hasOnWithoutColor ? { backgroundImage: '', textColor: '', striped: true } : null)
        continue
      }
      const avgRgb = averageRgb(onRgbs)
      const avgBrightness = onBrightness.reduce((sum, b) => sum + b, 0) / onBrightness.length
      const alpha = Math.min(1, Math.max(0, avgBrightness / 100))
      const layer = rgbaToCss(avgRgb, alpha)
      map.set(bridgeRoom.id, {
        backgroundImage: `linear-gradient(${layer}, ${layer})`,
        textColor: readableTextColor(compositeOver(avgRgb, pageBgRgb, alpha)),
      })
    }
    return map
  }, [bridgeRooms, devices, lights, unreachableDeviceIds])

  const temperatureByBridgeRoomId = useMemo(() => {
    const map = new Map<string, number>()
    if (!bridgeRooms || !devices || !temperatures) return map
    const deviceById = new Map(devices.map((d) => [d.id, d]))
    const temperatureById = new Map(temperatures.map((t) => [t.id, t]))
    for (const bridgeRoom of bridgeRooms) {
      for (const child of bridgeRoom.children ?? []) {
        if (child.rtype !== 'device') continue
        const device = deviceById.get(child.rid)
        if (!device) continue
        const services = device.services ?? []
        if (!services.some((s) => s.rtype === 'motion')) continue
        const temperatureRid = services.find((s) => s.rtype === 'temperature')?.rid
        if (!temperatureRid) continue
        const reading = temperatureById.get(temperatureRid)?.temperature
        if (!reading || reading.temperature_valid === false) continue
        map.set(bridgeRoom.id, reading.temperature)
        break
      }
    }
    return map
  }, [bridgeRooms, devices, temperatures])

  const groupedLightIdByBridgeRoomId = useMemo(() => {
    const map = new Map<string, string>()
    for (const bridgeRoom of bridgeRooms ?? []) {
      const rid = bridgeRoom.services?.find((s) => s.rtype === 'grouped_light')?.rid
      if (rid) map.set(bridgeRoom.id, rid)
    }
    return map
  }, [bridgeRooms])

  const groupedLightById = useMemo(() => new Map((groupedLights ?? []).map((g) => [g.id, g])), [groupedLights])

  const lightIdsByGroupedLightId = useMemo(() => {
    const map = new Map<string, string[]>()
    if (!bridgeRooms || !devices) return map
    const deviceById = new Map(devices.map((d) => [d.id, d]))
    for (const bridgeRoom of bridgeRooms) {
      const groupedLightId = bridgeRoom.services?.find((s) => s.rtype === 'grouped_light')?.rid
      if (!groupedLightId) continue
      const lightIds: string[] = []
      for (const child of bridgeRoom.children ?? []) {
        if (child.rtype !== 'device') continue
        const device = deviceById.get(child.rid)
        for (const service of device?.services ?? []) if (service.rtype === 'light') lightIds.push(service.rid)
      }
      map.set(groupedLightId, lightIds)
    }
    return map
  }, [bridgeRooms, devices])

  const globalGroupedLightId = useMemo(
    () => bridgeHome?.[0]?.services?.find((s) => s.rtype === 'grouped_light')?.rid,
    [bridgeHome],
  )
  const globalIsOn = Boolean(globalGroupedLightId && groupedLightById.get(globalGroupedLightId)?.on?.on)

  const refreshLightsAndGroupedLights = async () => {
    const [refreshedLights, refreshedGroupedLights, refreshedConnectivity] = await Promise.all([
      getV2Resource(source, 'light'),
      getV2Resource(source, 'grouped_light'),
      getV2Resource(source, 'zigbee_connectivity'),
    ])
    setZigbeeConnectivity(refreshedConnectivity as V2ZigbeeConnectivity[])
    setLights(refreshedLights as V2Light[])
    setGroupedLights(refreshedGroupedLights as V2GroupedLight[])
  }

  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastProcessedStreamEntryIdRef = useRef(-1)
  const refreshLightsAndGroupedLightsRef = useRef(refreshLightsAndGroupedLights)
  useEffect(() => {
    refreshLightsAndGroupedLightsRef.current = refreshLightsAndGroupedLights
  })

  useEffect(() => {
    const newEntries = streamEntries.filter((entry) => entry.id > lastProcessedStreamEntryIdRef.current)
    if (newEntries.length === 0) return
    lastProcessedStreamEntryIdRef.current = newEntries[newEntries.length - 1].id
    if (!newEntries.some((entry) => touchesLightPower(entry.raw) || touchesZigbeeConnectivity(entry.raw))) return
    if (settleTimerRef.current) clearTimeout(settleTimerRef.current)
    settleTimerRef.current = setTimeout(() => {
      settleTimerRef.current = null
      void refreshLightsAndGroupedLightsRef.current()
    }, LIGHT_EVENT_DEBOUNCE_MS)
  }, [streamEntries])

  useEffect(
    () => () => {
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current)
    },
    [],
  )

  const lastColorPatchStreamEntryIdRef = useRef(-1)

  useEffect(() => {
    const newEntries = streamEntries.filter((entry) => entry.id > lastColorPatchStreamEntryIdRef.current)
    if (newEntries.length === 0) return
    lastColorPatchStreamEntryIdRef.current = newEntries[newEntries.length - 1].id

    const patches = new Map<string, Partial<V2Light>>()
    for (const entry of newEntries) {
      let envelopes: { data?: Record<string, unknown>[] }[]
      try {
        envelopes = JSON.parse(entry.raw) as { data?: Record<string, unknown>[] }[]
      } catch {
        continue
      }
      for (const envelope of envelopes) {
        for (const item of envelope.data ?? []) {
          if (item.type !== 'light' || typeof item.id !== 'string') continue
          patches.set(item.id, { ...patches.get(item.id), ...item } as Partial<V2Light>)
        }
      }
    }
    if (patches.size === 0) return
    // oxlint-disable-next-line react/set-state-in-effect -- reacting to new eventstream entries (not deriving from render) is the point here
    setLights((prev) => prev?.map((light) => (patches.has(light.id) ? { ...light, ...patches.get(light.id) } : light)) ?? prev)
  }, [streamEntries])

  useEffect(() => {
    const PREVIEW_THROTTLE_MS = 120

    const applyPreview = (updates: { lightId: string; x: number; y: number; brightness: number }[]) => {
      setLights((prev) =>
        prev
          ? prev.map((l) => {
              const update = updates.find((u) => u.lightId === l.id)
              return update
                ? { ...l, color: { xy: { x: update.x, y: update.y } }, dimming: { brightness: update.brightness } }
                : l
            })
          : prev,
      )
    }

    let lastClientApplied = 0
    const unsubscribeMusicSync = musicSyncEngine.onLightPreview((updates) => {
      const now = performance.now()
      if (now - lastClientApplied < PREVIEW_THROTTLE_MS) return
      lastClientApplied = now
      applyPreview(updates)
    })

    let lastServerApplied = 0
    const entertainmentPreviewStream = new EventSource(withPairingToken(`${SERVER_URL}/local/entertainment-preview-stream`))
    entertainmentPreviewStream.onmessage = (e) => {
      const now = performance.now()
      if (now - lastServerApplied < PREVIEW_THROTTLE_MS) return
      lastServerApplied = now
      try {
        const data = JSON.parse(e.data) as { updates: { lightId: string; x: number; y: number; brightness: number }[] }
        applyPreview(data.updates)
      } catch {
      }
    }

    return () => {
      unsubscribeMusicSync()
      entertainmentPreviewStream.close()
    }
  }, [])

  return {
    bridgeRooms,
    devices,
    lights,
    setLights,
    groupedLights,
    setGroupedLights,
    scenes,
    setScenes,
    sceneFamilies,
    setSceneFamilies,
    setDevices,
    motionSensors,
    setMotionSensors,
    temperatures,
    setTemperatures,
    lightLevelSensors,
    setLightLevelSensors,
    contactSensors,
    setContactSensors,
    currentBridgeId,
    loading,
    musicAreaLightIds,
    refetchBridgeRooms,
    refreshLightsAndGroupedLights,
    devicesByBridgeRoomId,
    roomAverageColorByBridgeRoomId,
    temperatureByBridgeRoomId,
    groupedLightIdByBridgeRoomId,
    groupedLightById,
    lightIdsByGroupedLightId,
    globalGroupedLightId,
    globalIsOn,
  }
}
