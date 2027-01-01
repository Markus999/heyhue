import {
  createGroup as createLocalGroup,
  deleteGroup as deleteLocalGroup,
  getDevicePower as getLocalDevicePower,
  getDevices as getLocalDevices,
  getDeviceSoftwareUpdates as getLocalDeviceSoftwareUpdates,
  getAllV2Resources as getLocalAllV2Resources,
  getNewLights as getLocalNewLights,
  getNewSensors as getLocalNewSensors,
  getV1Resource as getLocalV1Resource,
  getV2Resource as getLocalV2Resource,
  renameGroup,
  renameLight,
  renameScene,
  renameSensor,
  searchForNewLights as searchForNewLocalLights,
  searchForNewSensors as searchForNewLocalSensors,
  setGroupPower,
  setLightBrightness,
  setLightColor,
  setLightColorTemp,
  setGroupScene,
  setLightPower,
  setSensorEnabled,
  updateGroup,
  type CreateGroupInput,
  type Device,
  type DevicePower,
  type DeviceSoftwareUpdate,
  type HueV1Method,
  type HueV2Method,
  type NewLightsResult,
  type UpdateGroupInput,
} from '../api/hueBridge'
import {
  createRemoteGroup,
  deleteRemoteGroup,
  getNewRemoteLights,
  getNewRemoteSensors,
  getRemoteAllV2Resources,
  getRemoteDevicePower,
  getRemoteDevices,
  getRemoteDeviceSoftwareUpdates,
  getRemoteV1Resource,
  getRemoteV2Resource,
  renameRemoteGroup,
  renameRemoteLight,
  renameRemoteScene,
  renameRemoteSensor,
  searchForNewRemoteLights,
  searchForNewRemoteSensors,
  setRemoteGroupPower,
  setRemoteGroupScene,
  setRemoteLightBrightness,
  updateRemoteGroup,
  setRemoteLightColor,
  setRemoteLightColorTemp,
  setRemoteLightPower,
  setRemoteSensorEnabled,
} from '../api/hueRemote'

export type {
  CreateGroupInput,
  Device,
  DevicePower,
  DeviceSoftwareUpdate,
  DeviceSoftwareUpdateState,
  HueV1Method,
  HueV2Method,
  NewLightsResult,
  UpdateGroupInput,
} from '../api/hueBridge'

export type BridgeSource =
  | { kind: 'local'; bridgeIp: string }
  | { kind: 'remote' }

export type PowerResourceType = 'lights' | 'groups' | 'sensors'

export type EntryResourceType = PowerResourceType | 'scenes'

export function setPower(
  source: BridgeSource,
  resourceType: PowerResourceType,
  id: string,
  on: boolean,
): Promise<void> {
  if (source.kind === 'local') {
    if (resourceType === 'lights') return setLightPower(source.bridgeIp, id, on)
    if (resourceType === 'groups') return setGroupPower(source.bridgeIp, id, on)
    return setSensorEnabled(source.bridgeIp, id, on)
  }
  if (resourceType === 'lights') return setRemoteLightPower(id, on)
  if (resourceType === 'groups') return setRemoteGroupPower(id, on)
  return setRemoteSensorEnabled(id, on)
}

export function activateGroupScene(source: BridgeSource, groupId: string, sceneId: string): Promise<void> {
  return source.kind === 'local'
    ? setGroupScene(source.bridgeIp, groupId, sceneId)
    : setRemoteGroupScene(groupId, sceneId)
}

export function setLightColorState(source: BridgeSource, id: string, hue: number, sat: number): Promise<void> {
  return source.kind === 'local'
    ? setLightColor(source.bridgeIp, id, hue, sat)
    : setRemoteLightColor(id, hue, sat)
}

export function setLightColorTempState(source: BridgeSource, id: string, mirek: number): Promise<void> {
  return source.kind === 'local'
    ? setLightColorTemp(source.bridgeIp, id, mirek)
    : setRemoteLightColorTemp(id, mirek)
}

export function setLightBrightnessState(source: BridgeSource, id: string, bri: number): Promise<void> {
  return source.kind === 'local'
    ? setLightBrightness(source.bridgeIp, id, bri)
    : setRemoteLightBrightness(id, bri)
}

export function setLightGradient(
  source: BridgeSource,
  v2Id: string,
  points: { color: { xy: { x: number; y: number } } }[],
  mode: string,
  options?: { releaseSeq?: number | null },
): Promise<unknown> {
  const releaseSeq = options?.releaseSeq
  return getV2Resource(source, `light/${v2Id}`, {
    method: 'PUT',
    body: { gradient: { points, mode } },
    headers: releaseSeq != null ? { 'x-heyhue-release-seq': String(releaseSeq) } : undefined,
  })
}

export function setLightFunction(source: BridgeSource, v2Id: string, fn: string): Promise<unknown> {
  return getV2Resource(source, `light/${v2Id}`, { method: 'PUT', body: { metadata: { function: fn } } })
}

export function setLightPowerup(source: BridgeSource, v2Id: string, powerup: Record<string, unknown>): Promise<unknown> {
  return getV2Resource(source, `light/${v2Id}`, { method: 'PUT', body: { powerup } })
}

export function setMotionSensitivity(source: BridgeSource, v2Id: string, value: number): Promise<unknown> {
  return getV2Resource(source, `motion/${v2Id}`, { method: 'PUT', body: { sensitivity: { sensitivity: value } } })
}

export function renameEntry(
  source: BridgeSource,
  resourceType: EntryResourceType,
  id: string,
  name: string,
): Promise<void> {
  if (source.kind === 'local') {
    if (resourceType === 'lights') return renameLight(source.bridgeIp, id, name)
    if (resourceType === 'groups') return renameGroup(source.bridgeIp, id, name)
    if (resourceType === 'sensors') return renameSensor(source.bridgeIp, id, name)
    return renameScene(source.bridgeIp, id, name)
  }
  if (resourceType === 'lights') return renameRemoteLight(id, name)
  if (resourceType === 'groups') return renameRemoteGroup(id, name)
  if (resourceType === 'sensors') return renameRemoteSensor(id, name)
  return renameRemoteScene(id, name)
}

export function createGroup(source: BridgeSource, input: CreateGroupInput): Promise<string> {
  return source.kind === 'local'
    ? createLocalGroup(source.bridgeIp, input)
    : createRemoteGroup(input)
}

export function deleteGroup(source: BridgeSource, id: string): Promise<void> {
  return source.kind === 'local'
    ? deleteLocalGroup(source.bridgeIp, id)
    : deleteRemoteGroup(id)
}

export function updateGroupDetails(source: BridgeSource, id: string, input: UpdateGroupInput): Promise<void> {
  return source.kind === 'local'
    ? updateGroup(source.bridgeIp, id, input)
    : updateRemoteGroup(id, input)
}

export function deleteDevice(source: BridgeSource, deviceId: string): Promise<unknown> {
  return getV2Resource(source, `device/${deviceId}`, { method: 'DELETE' })
}

export function renameDevice(source: BridgeSource, deviceId: string, name: string): Promise<unknown> {
  return getV2Resource(source, `device/${deviceId}`, { method: 'PUT', body: { metadata: { name } } })
}

export function deleteBridgeRoom(source: BridgeSource, bridgeRoomId: string): Promise<unknown> {
  return getV2Resource(source, `room/${bridgeRoomId}`, { method: 'DELETE' })
}

export type BridgeGroupKind = 'room' | 'zone'

export interface BridgeGroupChild {
  rid: string
  rtype: string
}

export interface BridgeGroup {
  id: string
  id_v1?: string
  metadata?: { name?: string; archetype?: string }
  children?: BridgeGroupChild[]
  services?: BridgeGroupChild[]
}

export function getBridgeGroups(source: BridgeSource, kind: BridgeGroupKind): Promise<BridgeGroup[]> {
  return getV2Resource(source, kind) as Promise<BridgeGroup[]>
}

export interface BridgeLightRef {
  id: string
  metadata?: { name?: string; function?: string }
  on?: { on: boolean }
  color?: { xy: { x: number; y: number } }
  color_temperature?: {
    mirek?: number
    mirek_valid?: boolean
    mirek_schema?: { mirek_minimum: number; mirek_maximum: number }
  }
  dimming?: { brightness: number }
  powerup?: { preset?: string }
  gradient?: {
    points?: { color: { xy: { x: number; y: number } } }[]
    mode?: string
    points_capable?: number
    mode_values?: string[]
  }
}

export function getBridgeLights(source: BridgeSource): Promise<BridgeLightRef[]> {
  return getV2Resource(source, 'light') as Promise<BridgeLightRef[]>
}

export async function createBridgeGroup(
  source: BridgeSource,
  kind: BridgeGroupKind,
  input: { name: string; archetype: string; childIds: string[] },
): Promise<string> {
  const childRtype = kind === 'room' ? 'device' : 'light'
  const result = await getV2Resource(source, kind, {
    method: 'POST',
    body: {
      children: input.childIds.map((rid) => ({ rid, rtype: childRtype })),
      metadata: { name: input.name, archetype: input.archetype },
    },
  })
  return (result[0] as { rid: string }).rid
}

export function updateBridgeGroup(
  source: BridgeSource,
  kind: BridgeGroupKind,
  id: string,
  input: { name?: string; archetype?: string; childIds?: string[] },
): Promise<unknown> {
  const childRtype = kind === 'room' ? 'device' : 'light'
  const metadata =
    input.name !== undefined || input.archetype !== undefined
      ? { ...(input.name !== undefined && { name: input.name }), ...(input.archetype !== undefined && { archetype: input.archetype }) }
      : undefined
  const body = {
    ...(metadata && { metadata }),
    ...(input.childIds !== undefined && {
      children: input.childIds.map((rid) => ({ rid, rtype: childRtype })),
    }),
  }
  return getV2Resource(source, `${kind}/${id}`, { method: 'PUT', body })
}

export function deleteBridgeGroup(source: BridgeSource, kind: BridgeGroupKind, id: string): Promise<unknown> {
  return getV2Resource(source, `${kind}/${id}`, { method: 'DELETE' })
}

export interface BridgeScene {
  id: string
  id_v1?: string
  metadata?: { name?: string; image?: { rid: string; rtype: string } }
  group?: { rid: string; rtype: string }
  actions?: unknown[]
  status?: { active?: 'inactive' | 'static' | 'dynamic_palette' }
  speed?: number
  auto_dynamic?: boolean
}

export function getBridgeScenes(source: BridgeSource): Promise<BridgeScene[]> {
  return getV2Resource(source, 'scene') as Promise<BridgeScene[]>
}

export function renameBridgeScene(source: BridgeSource, id: string, name: string): Promise<unknown> {
  return getV2Resource(source, `scene/${id}`, { method: 'PUT', body: { metadata: { name } } })
}

export function recallBridgeScene(source: BridgeSource, id: string): Promise<unknown> {
  return getV2Resource(source, `scene/${id}`, { method: 'PUT', body: { recall: { action: 'active' } } })
}

export function deleteBridgeScene(source: BridgeSource, id: string): Promise<unknown> {
  return getV2Resource(source, `scene/${id}`, { method: 'DELETE' })
}

export function setBridgeSceneDynamics(source: BridgeSource, id: string, speed: number, autoDynamic: boolean): Promise<unknown> {
  return getV2Resource(source, `scene/${id}`, { method: 'PUT', body: { speed, auto_dynamic: autoDynamic } })
}

export function representativeSceneBrightness(scene: BridgeScene): number {
  const brightnesses = ((scene.actions ?? []) as SceneAction[])
    .map((a) => (a.action?.dimming as { brightness?: number } | undefined)?.brightness)
    .filter((b): b is number => typeof b === 'number')
  return brightnesses.length > 0 ? Math.round(Math.max(...brightnesses)) : 100
}

export function scaleBridgeSceneBrightness(source: BridgeSource, scene: BridgeScene, targetBrightness: number): Promise<unknown> {
  const actions = (scene.actions ?? []) as SceneAction[]
  const currentMax = representativeSceneBrightness(scene)
  const ratio = currentMax > 0 ? targetBrightness / currentMax : 1
  const newActions: SceneAction[] = actions.map((a) => {
    const dimming = a.action?.dimming as { brightness?: number } | undefined
    if (typeof dimming?.brightness !== 'number') return a
    return { ...a, action: { ...a.action, dimming: { brightness: Math.max(1, Math.min(100, Math.round(dimming.brightness * ratio))) } } }
  })
  return getV2Resource(source, `scene/${scene.id}`, { method: 'PUT', body: { actions: newActions } })
}

export function setBridgeSceneLightAction(
  source: BridgeSource,
  scene: BridgeScene,
  lightId: string,
  xy: { x: number; y: number },
  brightness: number,
): Promise<unknown> {
  const actions = (scene.actions ?? []) as SceneAction[]
  const newAction = { on: { on: true }, color: { xy }, dimming: { brightness } }
  const existing = actions.some((a) => a.target.rid === lightId)
  const newActions: SceneAction[] = existing
    ? actions.map((a) => (a.target.rid === lightId ? { target: a.target, action: newAction } : a))
    : [...actions, { target: { rid: lightId, rtype: 'light' }, action: newAction }]
  return getV2Resource(source, `scene/${scene.id}`, { method: 'PUT', body: { actions: newActions } })
}

export function buildActionsFromCurrentState(lightIds: string[], lights: BridgeLightRef[]): SceneAction[] {
  return lightIds.map((rid) => {
    const light = lights.find((l) => l.id === rid)
    const action: Record<string, unknown> = {}
    if (light?.on) action.on = { on: light.on.on }
    if (light?.dimming?.brightness !== undefined) action.dimming = { brightness: light.dimming.brightness }
    if (light?.color_temperature?.mirek_valid && light.color_temperature.mirek != null) {
      action.color_temperature = { mirek: light.color_temperature.mirek }
    } else if (light?.color?.xy) {
      action.color = { xy: light.color.xy }
    }
    return { target: { rid, rtype: 'light' }, action }
  })
}

export function updateBridgeSceneWithCurrentState(
  source: BridgeSource,
  scene: BridgeScene,
  rooms: BridgeGroup[],
  zones: BridgeGroup[],
  devices: Device[],
  lights: BridgeLightRef[],
): Promise<unknown> {
  if (!scene.group) return Promise.reject(new Error('Scene has no group to resolve its lights from.'))
  const lightIds = resolveGroupLightIds(
    { id: scene.group.rid, rtype: scene.group.rtype as 'room' | 'zone' | 'bridge_home' },
    rooms,
    zones,
    devices,
  )
  return getV2Resource(source, `scene/${scene.id}`, { method: 'PUT', body: { actions: buildActionsFromCurrentState(lightIds, lights) } })
}

export interface SceneAction {
  target: { rid: string; rtype: string }
  action?: Record<string, unknown>
}

export async function createBridgeScene(
  source: BridgeSource,
  input: { name: string; groupId: string; groupRtype: 'room' | 'zone' | 'bridge_home'; actions: SceneAction[] },
): Promise<string> {
  const result = await getV2Resource(source, 'scene', {
    method: 'POST',
    body: {
      metadata: { name: input.name },
      group: { rid: input.groupId, rtype: input.groupRtype },
      actions: input.actions,
    },
  })
  return (result[0] as { rid: string }).rid
}

export function resolveGroupLightIds(
  target: { id: string; rtype: 'room' | 'zone' | 'bridge_home' },
  rooms: BridgeGroup[],
  zones: BridgeGroup[],
  devices: Device[],
): string[] {
  const deviceLightIds = (device: Device | undefined) => (device?.services ?? []).filter((s) => s.rtype === 'light').map((s) => s.rid)
  if (target.rtype === 'bridge_home') {
    return [...new Set(devices.flatMap(deviceLightIds))]
  }
  const group = (target.rtype === 'room' ? rooms : zones).find((g) => g.id === target.id)
  if (!group) return []
  if (target.rtype === 'zone') {
    return (group.children ?? []).filter((c) => c.rtype === 'light').map((c) => c.rid)
  }
  const deviceIds = (group.children ?? []).filter((c) => c.rtype === 'device').map((c) => c.rid)
  return [...new Set(deviceIds.flatMap((id) => deviceLightIds(devices.find((d) => d.id === id))))]
}

export async function materializeSceneForTarget(
  source: BridgeSource,
  template: BridgeScene,
  target: { id: string; rtype: 'room' | 'zone' | 'bridge_home' },
  rooms: BridgeGroup[],
  zones: BridgeGroup[],
  devices: Device[],
): Promise<string> {
  const targetLightIds = resolveGroupLightIds(target, rooms, zones, devices)
  const templateActions = (template.actions as SceneAction[] | undefined) ?? []
  const actions: SceneAction[] =
    templateActions.length > 0
      ? targetLightIds.map((rid, i) => ({
          target: { rid, rtype: 'light' },
          action: templateActions[i % templateActions.length].action,
        }))
      : targetLightIds.map((rid) => ({ target: { rid, rtype: 'light' } }))
  return createBridgeScene(source, {
    name: template.metadata?.name ?? 'Scene',
    groupId: target.id,
    groupRtype: target.rtype,
    actions,
  })
}

export interface BridgeBehaviorInstance {
  id: string
  script_id: string
  enabled: boolean
  status?: string
  configuration?: unknown
  state?: unknown
  metadata?: { name?: string }
}

export interface BridgeBehaviorScript {
  id: string
  metadata?: { name?: string; category?: string }
}

export function getBridgeBehaviorInstances(source: BridgeSource): Promise<BridgeBehaviorInstance[]> {
  return getV2Resource(source, 'behavior_instance') as Promise<BridgeBehaviorInstance[]>
}

export function getBridgeBehaviorScripts(source: BridgeSource): Promise<BridgeBehaviorScript[]> {
  return getV2Resource(source, 'behavior_script') as Promise<BridgeBehaviorScript[]>
}

export async function createBridgeBehaviorInstance(source: BridgeSource, body: Record<string, unknown>): Promise<string> {
  const result = await getV2Resource(source, 'behavior_instance', { method: 'POST', body })
  return (result[0] as { rid: string }).rid
}

export async function getBridgeHomeId(source: BridgeSource): Promise<string | null> {
  const [home] = (await getV2Resource(source, 'bridge_home')) as { id?: string }[]
  return home?.id ?? null
}

export async function getCurrentBridgeId(source: BridgeSource): Promise<string | null> {
  const [bridge] = (await getV2Resource(source, 'bridge')) as { bridge_id?: string }[]
  return bridge?.bridge_id?.toUpperCase() ?? null
}

export interface BridgeEntertainmentService {
  id: string
  id_v1?: string
  owner?: { rid: string; rtype: string }
  renderer?: boolean
  renderer_reference?: { rid: string; rtype: string }
  proxy?: boolean
  segments?: { configurable: boolean; max_segments: number; segments: { start: number; length: number }[] }
}

export function getBridgeEntertainmentServices(source: BridgeSource): Promise<BridgeEntertainmentService[]> {
  return getV2Resource(source, 'entertainment') as Promise<BridgeEntertainmentService[]>
}

export interface BridgeEntertainmentConfiguration {
  id: string
  id_v1?: string
  metadata?: { name?: string }
  configuration_type?: 'screen' | 'monitor' | 'music' | '3dspace' | 'other'
  status?: 'active' | 'inactive'
  stream_proxy?: { mode?: 'auto' | 'manual'; node?: { rid: string; rtype: string } }
  channels?: {
    channel_id: number
    position?: { x: number; y: number; z: number }
    members?: { service: { rid: string; rtype: string }; index: number }[]
  }[]
  locations?: {
    service_locations?: {
      service: { rid: string; rtype: string }
      positions?: { x: number; y: number; z: number }[]
    }[]
  }
  light_services?: { rid: string; rtype: string }[]
}

export function getBridgeEntertainmentConfigurations(
  source: BridgeSource,
): Promise<BridgeEntertainmentConfiguration[]> {
  return getV2Resource(source, 'entertainment_configuration') as Promise<BridgeEntertainmentConfiguration[]>
}

export interface EntertainmentLightPosition {
  entertainmentServiceId: string
  positions: { x: number; y: number; z: number }[]
}

export async function createBridgeEntertainmentConfiguration(
  source: BridgeSource,
  input: {
    name: string
    configurationType: NonNullable<BridgeEntertainmentConfiguration['configuration_type']>
    positions: EntertainmentLightPosition[]
  },
): Promise<string> {
  const result = await getV2Resource(source, 'entertainment_configuration', {
    method: 'POST',
    body: {
      metadata: { name: input.name },
      configuration_type: input.configurationType,
      locations: {
        service_locations: input.positions.map((p) => ({
          service: { rid: p.entertainmentServiceId, rtype: 'entertainment' },
          positions: p.positions,
        })),
      },
    },
  })
  return (result[0] as { rid: string }).rid
}

export function updateBridgeEntertainmentConfiguration(
  source: BridgeSource,
  id: string,
  input: {
    name?: string
    configurationType?: BridgeEntertainmentConfiguration['configuration_type']
    positions?: EntertainmentLightPosition[]
    streamProxy?: { mode: 'auto' | 'manual'; node?: { rid: string; rtype: string } }
  },
): Promise<unknown> {
  const body = {
    ...(input.name !== undefined && { metadata: { name: input.name } }),
    ...(input.configurationType !== undefined && { configuration_type: input.configurationType }),
    ...(input.positions !== undefined && {
      locations: {
        service_locations: input.positions.map((p) => ({
          service: { rid: p.entertainmentServiceId, rtype: 'entertainment' },
          positions: p.positions,
        })),
      },
    }),
    ...(input.streamProxy !== undefined && { stream_proxy: input.streamProxy }),
  }
  return getV2Resource(source, `entertainment_configuration/${id}`, { method: 'PUT', body })
}

export async function getBridgeResourceId(source: BridgeSource): Promise<string | null> {
  const bridges = (await getV2Resource(source, 'bridge')) as { owner?: { rid: string } }[]
  const deviceId = bridges[0]?.owner?.rid
  if (!deviceId) return null
  const devices = await getDevices(source)
  const device = devices.find((d) => d.id === deviceId)
  return device?.services?.find((s) => s.rtype === 'entertainment')?.rid ?? null
}

export function setBridgeEntertainmentStreaming(
  source: BridgeSource,
  id: string,
  action: 'start' | 'stop',
): Promise<unknown> {
  return getV2Resource(source, `entertainment_configuration/${id}`, { method: 'PUT', body: { action } })
}

export function deleteBridgeEntertainmentConfiguration(source: BridgeSource, id: string): Promise<unknown> {
  return getV2Resource(source, `entertainment_configuration/${id}`, { method: 'DELETE' })
}

export function getDeviceSoftwareUpdates(source: BridgeSource): Promise<DeviceSoftwareUpdate[]> {
  return source.kind === 'local'
    ? getLocalDeviceSoftwareUpdates(source.bridgeIp)
    : getRemoteDeviceSoftwareUpdates()
}

export function installDeviceUpdate(source: BridgeSource, deviceSoftwareUpdateId: string): Promise<unknown> {
  return getV2Resource(source, `device_software_update/${deviceSoftwareUpdateId}`, {
    method: 'PUT',
    body: { install: { install_state: 'install' } },
  })
}

export function getDevicePower(source: BridgeSource): Promise<DevicePower[]> {
  return source.kind === 'local' ? getLocalDevicePower(source.bridgeIp) : getRemoteDevicePower()
}

export function getDevices(source: BridgeSource): Promise<Device[]> {
  return source.kind === 'local' ? getLocalDevices(source.bridgeIp) : getRemoteDevices()
}

export async function searchForNewLights(source: BridgeSource, deviceIds?: string[]): Promise<{ zigbeeJoinWindowOpened: boolean }> {
  const zigbeeJoinWindowOpened = await openZigbeeJoinWindow(source)
  await (source.kind === 'local'
    ? searchForNewLocalLights(source.bridgeIp, deviceIds)
    : searchForNewRemoteLights(deviceIds))
  return { zigbeeJoinWindowOpened }
}

export function getNewLights(source: BridgeSource): Promise<NewLightsResult> {
  return source.kind === 'local'
    ? getLocalNewLights(source.bridgeIp)
    : getNewRemoteLights()
}

async function openZigbeeJoinWindow(source: BridgeSource): Promise<boolean> {
  try {
    const discovery = await getV2Resource(source, 'zigbee_device_discovery')
    const entry = discovery[0] as { id?: string; action?: { action_type_values?: string[] } } | undefined
    const id = entry?.id
    if (!id) {
      console.warn('[zigbee-join-window] no zigbee_device_discovery resource id on this bridge')
      return false
    }
    const availableActionTypes = entry?.action?.action_type_values ?? []
    const actionType = availableActionTypes.includes('search_allow_default_link_key')
      ? 'search_allow_default_link_key'
      : (availableActionTypes[0] ?? 'search')
    await getV2Resource(source, `zigbee_device_discovery/${id}`, {
      method: 'PUT',
      body: { action: { action_type: actionType } },
    })
    return true
  } catch (err) {
    console.warn('[zigbee-join-window] failed to open:', err instanceof Error ? err.message : err)
    return false
  }
}

export async function searchForNewSensors(source: BridgeSource): Promise<{ zigbeeJoinWindowOpened: boolean }> {
  const zigbeeJoinWindowOpened = await openZigbeeJoinWindow(source)
  await (source.kind === 'local'
    ? searchForNewLocalSensors(source.bridgeIp)
    : searchForNewRemoteSensors())
  return { zigbeeJoinWindowOpened }
}

export function getNewSensors(source: BridgeSource): Promise<NewLightsResult> {
  return source.kind === 'local'
    ? getLocalNewSensors(source.bridgeIp)
    : getNewRemoteSensors()
}

export function getV2Resource(
  source: BridgeSource,
  resource: string,
  options?: { method?: HueV2Method; body?: unknown; headers?: Record<string, string> },
): Promise<unknown[]> {
  if (resource === '') {
    return source.kind === 'local'
      ? getLocalAllV2Resources(source.bridgeIp)
      : getRemoteAllV2Resources()
  }
  if (source.kind === 'local') return getLocalV2Resource(resource, source.bridgeIp, options)
  return getRemoteV2Resource(resource, options && { method: options.method, body: options.body })
}

export function getV1Resource(
  source: BridgeSource,
  path: string,
  options?: { method?: HueV1Method; body?: unknown },
): Promise<unknown> {
  return source.kind === 'local'
    ? getLocalV1Resource(source.bridgeIp, path, options)
    : getRemoteV1Resource(path, options)
}

interface V2RoomChild {
  rid: string
  rtype: string
}

interface V2RoomLike {
  id: string
  children?: V2RoomChild[]
}

export async function moveDeviceToRoom(
  source: BridgeSource,
  deviceId: string,
  fromRoom: V2RoomLike,
  toRoom: V2RoomLike,
): Promise<void> {
  const newFromChildren = (fromRoom.children ?? []).filter((c) => c.rid !== deviceId)
  const alreadyInTarget = (toRoom.children ?? []).some((c) => c.rid === deviceId)
  const newToChildren = alreadyInTarget
    ? (toRoom.children ?? [])
    : [...(toRoom.children ?? []), { rid: deviceId, rtype: 'device' }]
  await getV2Resource(source, `room/${fromRoom.id}`, { method: 'PUT', body: { children: newFromChildren } })
  await getV2Resource(source, `room/${toRoom.id}`, { method: 'PUT', body: { children: newToChildren } })
}

export async function setGroupedLightPower(source: BridgeSource, groupedLightId: string, on: boolean): Promise<void> {
  await getV2Resource(source, `grouped_light/${groupedLightId}`, { method: 'PUT', body: { on: { on } } })
}

export interface BridgeGroupedLight {
  id: string
  on?: { on: boolean }
  dimming?: { brightness: number }
}

export function getBridgeGroupedLights(source: BridgeSource): Promise<BridgeGroupedLight[]> {
  return getV2Resource(source, 'grouped_light') as Promise<BridgeGroupedLight[]>
}

export async function setLightPowerV2(source: BridgeSource, lightId: string, on: boolean): Promise<void> {
  await getV2Resource(source, `light/${lightId}`, { method: 'PUT', body: { on: { on } } })
}

export async function setLightDimmingV2(source: BridgeSource, lightId: string, brightness: number): Promise<void> {
  await getV2Resource(source, `light/${lightId}`, { method: 'PUT', body: { dimming: { brightness } } })
}

export async function setLightColorV2(
  source: BridgeSource,
  lightId: string,
  xy: { x: number; y: number },
): Promise<void> {
  await getV2Resource(source, `light/${lightId}`, { method: 'PUT', body: { color: { xy } } })
}

export async function setLightColorTempV2(source: BridgeSource, lightId: string, mirek: number): Promise<void> {
  await getV2Resource(source, `light/${lightId}`, { method: 'PUT', body: { color_temperature: { mirek } } })
}

export async function setGroupedLightDimmingV2(
  source: BridgeSource,
  groupedLightId: string,
  brightness: number,
): Promise<void> {
  await getV2Resource(source, `grouped_light/${groupedLightId}`, { method: 'PUT', body: { dimming: { brightness } } })
}

export async function recallScene(source: BridgeSource, sceneId: string): Promise<void> {
  await getV2Resource(source, `scene/${sceneId}`, { method: 'PUT', body: { recall: { action: 'active' } } })
}
