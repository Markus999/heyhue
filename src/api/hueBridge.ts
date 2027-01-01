import { reportQueueDepth } from '../lib/bridgeQueueStatus'
import { SERVER_URL } from './hueRemote'

export const DEVICE_TYPE = 'heyhue#local'

export interface PairSuccess {
  username: string
  clientkey?: string
}

export class LinkButtonNotPressedError extends Error {
  constructor() {
    super('Link button not pressed')
    this.name = 'LinkButtonNotPressedError'
  }
}

export class HueApiError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'HueApiError'
  }
}

export class BridgeUnreachableError extends Error {
  constructor(ip: string) {
    super(`Could not reach the bridge at ${ip}`)
    this.name = 'BridgeUnreachableError'
  }
}

async function fetchV1(bridgeIp: string, path: string, init?: RequestInit): Promise<unknown> {
  let res: Response
  try {
    res = await fetch(`${SERVER_URL}/local/v1${path ? `/${path}` : ''}?ip=${encodeURIComponent(bridgeIp)}`, init)
  } catch {
    throw new Error(`Could not reach the HeyHue server at ${SERVER_URL}. Is it running?`)
  }
  if (!res.ok) {
    if (res.status === 502) throw new BridgeUnreachableError(bridgeIp)
    const payload = (await res.json().catch(() => ({}))) as { error?: string }
    throw new HueApiError(payload.error ?? `Server responded ${res.status}`)
  }
  return res.json()
}

interface HueV1SuccessEntry {
  success: PairSuccess
}
interface HueV1ErrorEntry {
  error: { type: number; address: string; description: string }
}
type HueV1Entry = HueV1SuccessEntry | HueV1ErrorEntry

export async function pairBridge(
  bridgeIp: string,
  devicetype: string = DEVICE_TYPE,
): Promise<PairSuccess> {
  let res: Response
  try {
    res = await fetch(`${SERVER_URL}/local/pair?ip=${encodeURIComponent(bridgeIp)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ devicetype }),
    })
  } catch {
    throw new Error(`Could not reach the HeyHue server at ${SERVER_URL}. Is it running?`)
  }

  if (!res.ok) {
    if (res.status === 502) throw new BridgeUnreachableError(bridgeIp)
    const payload = (await res.json().catch(() => ({}))) as { error?: string }
    throw new HueApiError(payload.error ?? `Server responded ${res.status}`)
  }

  const payload = (await res.json()) as HueV1Entry[] | HueV1Entry
  const entry = Array.isArray(payload) ? payload[0] : payload

  if ('error' in entry) {
    if (entry.error.type === 101) {
      throw new LinkButtonNotPressedError()
    }
    throw new HueApiError(entry.error.description)
  }

  return entry.success
}

export async function getBridgeConfig(bridgeIp: string): Promise<{ bridgeid: string; name?: string }> {
  let res: Response
  try {
    res = await fetch(`${SERVER_URL}/local/bridge-config?ip=${encodeURIComponent(bridgeIp)}`)
  } catch {
    throw new Error(`Could not reach the HeyHue server at ${SERVER_URL}. Is it running?`)
  }
  if (!res.ok) {
    if (res.status === 502) throw new BridgeUnreachableError(bridgeIp)
    const payload = (await res.json().catch(() => ({}))) as { error?: string }
    throw new HueApiError(payload.error ?? `Server responded ${res.status}`)
  }
  return res.json()
}

export async function getFullState(bridgeIp: string): Promise<Record<string, unknown>> {
  const payload = (await fetchV1(bridgeIp, '')) as HueV1Entry[] | Record<string, unknown>

  if (Array.isArray(payload)) {
    const entry = payload[0]
    if (entry && 'error' in entry) {
      throw new HueApiError(entry.error.description)
    }
  }

  return payload as Record<string, unknown>
}

export interface NewLightsResult {
  lights: { id: string; name: string }[]
  lastScan: string
}

export async function searchForNewLights(bridgeIp: string, deviceIds?: string[]): Promise<void> {
  const payload = (await fetchV1(bridgeIp, 'lights', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(deviceIds && deviceIds.length > 0 ? { deviceid: deviceIds } : {}),
  })) as HueV1Entry[]
  const errorEntry = payload.find((entry): entry is HueV1ErrorEntry => 'error' in entry)
  if (errorEntry) {
    throw new HueApiError(errorEntry.error.description)
  }
}

export async function getNewLights(bridgeIp: string): Promise<NewLightsResult> {
  const payload = (await fetchV1(bridgeIp, 'lights/new')) as HueV1Entry[] | Record<string, { name?: string } | string>
  if (Array.isArray(payload)) {
    const entry = payload[0]
    if (entry && 'error' in entry) {
      throw new HueApiError(entry.error.description)
    }
    return { lights: [], lastScan: 'none' }
  }

  const { lastscan, ...rest } = payload
  const lights = Object.entries(rest as Record<string, { name?: string }>).map(([id, light]) => ({
    id,
    name: light.name ?? `Light ${id}`,
  }))
  return { lights, lastScan: typeof lastscan === 'string' ? lastscan : 'none' }
}

export async function searchForNewSensors(bridgeIp: string): Promise<void> {
  const payload = (await fetchV1(bridgeIp, 'sensors', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })) as HueV1Entry[]
  const errorEntry = payload.find((entry): entry is HueV1ErrorEntry => 'error' in entry)
  if (errorEntry) {
    throw new HueApiError(errorEntry.error.description)
  }
}

export async function getNewSensors(bridgeIp: string): Promise<NewLightsResult> {
  const payload = (await fetchV1(bridgeIp, 'sensors/new')) as HueV1Entry[] | Record<string, { name?: string } | string>
  if (Array.isArray(payload)) {
    const entry = payload[0]
    if (entry && 'error' in entry) {
      throw new HueApiError(entry.error.description)
    }
    return { lights: [], lastScan: 'none' }
  }

  const { lastscan, ...rest } = payload
  const sensors = Object.entries(rest as Record<string, { name?: string }>).map(([id, sensor]) => ({
    id,
    name: sensor.name ?? `Sensor ${id}`,
  }))
  return { lights: sensors, lastScan: typeof lastscan === 'string' ? lastscan : 'none' }
}

export type DeviceSoftwareUpdateState =
  | 'no_update'
  | 'update_available'
  | 'ready_to_install'
  | 'installing'
  | 'install_failed'

export interface DeviceSoftwareUpdate {
  id: string
  owner?: { rid: string; rtype: string }
  state?: DeviceSoftwareUpdateState
  problems?: string[]
  [key: string]: unknown
}

export interface DevicePower {
  id: string
  owner?: { rid: string; rtype: string }
  power_state?: { battery_state?: string; battery_level?: number }
  [key: string]: unknown
}

export interface Device {
  id: string
  id_v1?: string | null
  metadata?: { name?: string; archetype?: string }
  product_data?: { model_id?: string; product_name?: string; software_version?: string }
  services?: { rid: string; rtype: string }[]
  [key: string]: unknown
}

interface HueV2Response<T> {
  errors?: { description: string }[]
  data?: T[]
  error?: string
}

export type HueV2Method = 'GET' | 'PUT' | 'POST' | 'DELETE'

export async function getV2Resource<T = unknown>(
  resource: string,
  bridgeIp: string,
  options?: { method?: HueV2Method; body?: unknown; headers?: Record<string, string> },
): Promise<T[]> {
  const { method = 'GET', body, headers: extraHeaders } = options ?? {}
  const hasBody = body !== undefined
  let res: Response
  try {
    res = await fetch(`${SERVER_URL}/local/clip-v2/${resource}?ip=${encodeURIComponent(bridgeIp)}`, {
      method,
      headers: hasBody ? { ...extraHeaders, 'Content-Type': 'application/json' } : extraHeaders,
      body: hasBody ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new Error(`Could not reach the HeyHue server at ${SERVER_URL}. Is it running?`)
  }
  reportQueueDepthFromResponse(res)

  const payload = (await res.json()) as HueV2Response<T> & { reason?: unknown }
  if (!res.ok || (payload.errors && payload.errors.length > 0)) {
    const err = new HueApiError(
      payload.errors?.[0]?.description ?? payload.error ?? `Bridge responded ${res.status} ${res.statusText}`,
    )
    if (typeof payload.reason === 'string') Object.assign(err, { reason: payload.reason })
    throw err
  }
  return payload.data ?? []
}

function reportQueueDepthFromResponse(res: Response): void {
  const depth = Number(res.headers.get('X-Hue-Queue-Depth'))
  if (!Number.isNaN(depth)) reportQueueDepth(depth)
}

export async function getAllV2Resources<T = unknown>(bridgeIp: string): Promise<T[]> {
  let res: Response
  try {
    res = await fetch(`${SERVER_URL}/local/clip-v2-resource?ip=${encodeURIComponent(bridgeIp)}`)
  } catch {
    throw new Error(`Could not reach the HeyHue server at ${SERVER_URL}. Is it running?`)
  }
  reportQueueDepthFromResponse(res)

  const payload = (await res.json()) as HueV2Response<T>
  if (!res.ok || (payload.errors && payload.errors.length > 0)) {
    throw new HueApiError(
      payload.errors?.[0]?.description ?? payload.error ?? `Bridge responded ${res.status} ${res.statusText}`,
    )
  }
  return payload.data ?? []
}

export interface BridgeQueueEntry {
  id: number
  method: string
  resource: string
  priority: 'heartbeat' | 'mutation' | 'background' | 'read'
  status: 'queued' | 'running'
  waitedMs: number
}

export interface BridgeQueueSnapshot {
  ip: string
  settings: { maxConcurrent: number; minTime: number }
  running: number
  queued: number
  entries: BridgeQueueEntry[]
}

export async function getQueueSnapshot(bridgeIp: string): Promise<BridgeQueueSnapshot> {
  const res = await fetch(`${SERVER_URL}/local/queue?ip=${encodeURIComponent(bridgeIp)}`)
  if (!res.ok) throw new Error(`Failed to load queue status (HTTP ${res.status})`)
  return (await res.json()) as BridgeQueueSnapshot
}

export type HueV1Method = 'GET' | 'PUT' | 'POST' | 'DELETE'

export async function getV1Resource(
  bridgeIp: string,
  path: string,
  options?: { method?: HueV1Method; body?: unknown },
): Promise<unknown> {
  const { method = 'GET', body } = options ?? {}
  const payload = await fetchV1(bridgeIp, path, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  if (Array.isArray(payload)) {
    const errorEntry = (payload as HueV1Entry[]).find((entry): entry is HueV1ErrorEntry => 'error' in entry)
    if (errorEntry) throw new HueApiError(errorEntry.error.description)
  }
  return payload
}

export async function dumpToFile(entry: {
  path: string
  method: string
  url: string
  data: unknown
  apiVersion: 'v1' | 'v2' | 'heyhue'
}): Promise<{ path: string }> {
  let res: Response
  try {
    res = await fetch(`${SERVER_URL}/local/dump-to-file`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry),
    })
  } catch {
    throw new Error(`Could not reach the HeyHue server at ${SERVER_URL}. Is it running?`)
  }
  const payload = (await res.json()) as { path?: string; error?: string }
  if (!res.ok) throw new HueApiError(payload.error ?? `Server responded ${res.status}`)
  return { path: payload.path ?? '' }
}

export function getDeviceSoftwareUpdates(bridgeIp: string): Promise<DeviceSoftwareUpdate[]> {
  return getV2Resource('device_software_update', bridgeIp)
}

export function getDevicePower(bridgeIp: string): Promise<DevicePower[]> {
  return getV2Resource('device_power', bridgeIp)
}

export function getDevices(bridgeIp: string): Promise<Device[]> {
  return getV2Resource('device', bridgeIp)
}

async function putState(bridgeIp: string, path: string, body: Record<string, unknown>): Promise<void> {
  const payload = (await fetchV1(bridgeIp, path, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })) as HueV1Entry[]
  const errorEntry = payload.find((entry): entry is HueV1ErrorEntry => 'error' in entry)
  if (errorEntry) {
    throw new HueApiError(errorEntry.error.description)
  }
}

export function setLightPower(bridgeIp: string, lightId: string, on: boolean): Promise<void> {
  return putState(bridgeIp, `lights/${lightId}/state`, { on })
}

export function setLightColor(bridgeIp: string, lightId: string, hue: number, sat: number): Promise<void> {
  return putState(bridgeIp, `lights/${lightId}/state`, { hue, sat })
}

export function setLightColorTemp(bridgeIp: string, lightId: string, mirek: number): Promise<void> {
  return putState(bridgeIp, `lights/${lightId}/state`, { ct: mirek })
}

export function setLightBrightness(bridgeIp: string, lightId: string, bri: number): Promise<void> {
  return putState(bridgeIp, `lights/${lightId}/state`, { bri })
}

export function setGroupPower(bridgeIp: string, groupId: string, on: boolean): Promise<void> {
  return putState(bridgeIp, `groups/${groupId}/action`, { on })
}

export function setGroupScene(bridgeIp: string, groupId: string, sceneId: string): Promise<void> {
  return putState(bridgeIp, `groups/${groupId}/action`, { scene: sceneId })
}

export function renameLight(bridgeIp: string, lightId: string, name: string): Promise<void> {
  return putState(bridgeIp, `lights/${lightId}`, { name })
}

export function renameGroup(bridgeIp: string, groupId: string, name: string): Promise<void> {
  return putState(bridgeIp, `groups/${groupId}`, { name })
}

export function renameScene(bridgeIp: string, sceneId: string, name: string): Promise<void> {
  return putState(bridgeIp, `scenes/${sceneId}`, { name })
}

export function renameSensor(bridgeIp: string, sensorId: string, name: string): Promise<void> {
  return putState(bridgeIp, `sensors/${sensorId}`, { name })
}

export function setSensorEnabled(bridgeIp: string, sensorId: string, on: boolean): Promise<void> {
  return putState(bridgeIp, `sensors/${sensorId}/config`, { on })
}

export async function deleteGroup(bridgeIp: string, groupId: string): Promise<void> {
  const payload = (await fetchV1(bridgeIp, `groups/${groupId}`, { method: 'DELETE' })) as HueV1Entry[]
  const errorEntry = payload.find((entry): entry is HueV1ErrorEntry => 'error' in entry)
  if (errorEntry) {
    throw new HueApiError(errorEntry.error.description)
  }
}

export const CREATABLE_GROUP_TYPES = ['Room', 'Zone', 'LightGroup', 'Entertainment'] as const
export type GroupType = (typeof CREATABLE_GROUP_TYPES)[number]

export function groupTypeUsesClass(type: GroupType): boolean {
  return type === 'Room' || type === 'Zone' || type === 'Entertainment'
}

export interface CreateGroupInput {
  name: string
  lights: string[]
  type: GroupType
  class?: string
}

interface GroupCreatedEntry {
  success: { id: string }
}

export async function createGroup(bridgeIp: string, input: CreateGroupInput): Promise<string> {
  const payload = (await fetchV1(bridgeIp, 'groups', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: input.name,
      lights: input.lights,
      type: input.type,
      ...(groupTypeUsesClass(input.type) ? { class: input.class } : {}),
    }),
  })) as (GroupCreatedEntry | HueV1ErrorEntry)[]
  const errorEntry = payload.find((entry): entry is HueV1ErrorEntry => 'error' in entry)
  if (errorEntry) {
    throw new HueApiError(errorEntry.error.description)
  }
  const successEntry = payload.find((entry): entry is GroupCreatedEntry => 'success' in entry)
  if (!successEntry) {
    throw new HueApiError('Unexpected response creating group')
  }
  return successEntry.success.id
}

export interface UpdateGroupInput {
  name: string
  lights: string[]
  class?: string
}

export function updateGroup(bridgeIp: string, groupId: string, input: UpdateGroupInput): Promise<void> {
  return putState(bridgeIp, `groups/${groupId}`, {
    name: input.name,
    lights: input.lights,
    ...(input.class ? { class: input.class } : {}),
  })
}
