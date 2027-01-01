import type {
  CreateGroupInput,
  Device,
  DevicePower,
  DeviceSoftwareUpdate,
  HueV1Method,
  HueV2Method,
  NewLightsResult,
  UpdateGroupInput,
} from './hueBridge'

export const SERVER_URL =
  import.meta.env.VITE_SERVER_URL ??
  (import.meta.env.DEV ? `https://${window.location.hostname}:8787` : window.location.origin)

export interface RemoteStatus {
  connected: boolean
  username?: string
}

export function remoteLoginUrl(): string {
  return `${SERVER_URL}/auth/hue/login`
}

export async function getRemoteStatus(): Promise<RemoteStatus> {
  const res = await fetch(`${SERVER_URL}/auth/hue/status`)
  if (!res.ok) throw new Error(`Status check failed: ${res.status}`)
  return res.json()
}

export async function remoteLogout(): Promise<void> {
  await fetch(`${SERVER_URL}/auth/hue/logout`, { method: 'POST' })
}

export class BridgeNotRegisteredError extends Error {}

export async function registerLocalBridge(
  ip: string,
  bridgeId: string,
  appKey?: string,
  clientKey?: string,
): Promise<void> {
  const res = await fetch(`${SERVER_URL}/local/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ip, appKey, bridgeId, clientKey }),
  })
  if (!res.ok) {
    const body: { error?: string; code?: string } | null = await res.json().catch(() => null)
    if (body?.code === 'no_app_key') throw new BridgeNotRegisteredError(body.error)
    throw new Error(body?.error ?? `Registering with the backend failed (HTTP ${res.status}).`)
  }
}

export async function unregisterLocalBridge(ip: string): Promise<void> {
  await fetch(`${SERVER_URL}/local/unregister`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ip }),
  })
}

export interface KnownBridge {
  bridgeId: string
  ip: string
  hasClientKey: boolean
  lastSeenAt: number
  eventstream: 'connected' | 'connecting' | 'retrying' | 'paused' | 'off'
}

export async function listKnownBridges(): Promise<KnownBridge[]> {
  const res = await fetch(`${SERVER_URL}/bridges`)
  if (!res.ok) throw new Error(`Failed to load known bridges: ${res.status}`)
  const { bridges } = await res.json()
  return bridges
}

export async function reconnectKnownBridge(bridgeId: string): Promise<void> {
  const res = await fetch(`${SERVER_URL}/bridges/${encodeURIComponent(bridgeId)}/reconnect`, { method: 'POST' })
  if (res.ok) return
  const payload = await res.json().catch(() => null)
  throw new Error(payload?.error ?? `Failed to reconnect: ${res.status}`)
}

export async function getKnownBridgeCredential(
  bridgeId: string,
): Promise<{ ip: string; appKey: string; clientKey?: string } | null> {
  const res = await fetch(`${SERVER_URL}/bridges/${encodeURIComponent(bridgeId)}`)
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`Failed to load bridge credential: ${res.status}`)
  const { ip, appKey, clientKey } = await res.json()
  return { ip, appKey, clientKey: clientKey ?? undefined }
}

export async function getRemoteState(): Promise<Record<string, unknown>> {
  let res: Response
  try {
    res = await fetch(`${SERVER_URL}/remote/state`)
  } catch {
    throw new Error(`Could not reach the HeyHue server at ${SERVER_URL}. Is it running?`)
  }

  const payload = await res.json()
  if (!res.ok) {
    throw new Error(payload.error ?? `Server responded ${res.status}`)
  }
  return payload as Record<string, unknown>
}

async function putRemote(path: string, body: Record<string, unknown>): Promise<void> {
  let res: Response
  try {
    res = await fetch(`${SERVER_URL}${path}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    throw new Error(`Could not reach the HeyHue server at ${SERVER_URL}. Is it running?`)
  }

  if (!res.ok) {
    const payload = await res.json().catch(() => ({}))
    throw new Error(payload.error ?? `Server responded ${res.status}`)
  }
}

export function setRemoteLightPower(lightId: string, on: boolean): Promise<void> {
  return putRemote(`/remote/lights/${lightId}/state`, { on })
}

export function setRemoteLightColor(lightId: string, hue: number, sat: number): Promise<void> {
  return putRemote(`/remote/lights/${lightId}/state`, { hue, sat })
}

export function setRemoteLightColorTemp(lightId: string, mirek: number): Promise<void> {
  return putRemote(`/remote/lights/${lightId}/state`, { ct: mirek })
}

export function setRemoteLightBrightness(lightId: string, bri: number): Promise<void> {
  return putRemote(`/remote/lights/${lightId}/state`, { bri })
}

export function setRemoteGroupPower(groupId: string, on: boolean): Promise<void> {
  return putRemote(`/remote/groups/${groupId}/action`, { on })
}

export function setRemoteGroupScene(groupId: string, sceneId: string): Promise<void> {
  return putRemote(`/remote/groups/${groupId}/action`, { scene: sceneId })
}

export function renameRemoteLight(lightId: string, name: string): Promise<void> {
  return putRemote(`/remote/lights/${lightId}`, { name })
}

export function renameRemoteGroup(groupId: string, name: string): Promise<void> {
  return putRemote(`/remote/groups/${groupId}`, { name })
}

export function renameRemoteScene(sceneId: string, name: string): Promise<void> {
  return putRemote(`/remote/scenes/${sceneId}`, { name })
}

export function renameRemoteSensor(sensorId: string, name: string): Promise<void> {
  return putRemote(`/remote/sensors/${sensorId}`, { name })
}

export function setRemoteSensorEnabled(sensorId: string, on: boolean): Promise<void> {
  return putRemote(`/remote/sensors/${sensorId}/config`, { on })
}

export async function deleteRemoteGroup(groupId: string): Promise<void> {
  let res: Response
  try {
    res = await fetch(`${SERVER_URL}/remote/groups/${groupId}`, { method: 'DELETE' })
  } catch {
    throw new Error(`Could not reach the HeyHue server at ${SERVER_URL}. Is it running?`)
  }

  if (!res.ok) {
    const payload = await res.json().catch(() => ({}))
    throw new Error(payload.error ?? `Server responded ${res.status}`)
  }
}

export async function createRemoteGroup(input: CreateGroupInput): Promise<string> {
  let res: Response
  try {
    res = await fetch(`${SERVER_URL}/remote/groups`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    })
  } catch {
    throw new Error(`Could not reach the HeyHue server at ${SERVER_URL}. Is it running?`)
  }

  const payload = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(payload.error ?? `Server responded ${res.status}`)
  }
  return payload.id
}

export function updateRemoteGroup(groupId: string, input: UpdateGroupInput): Promise<void> {
  return putRemote(`/remote/groups/${groupId}`, {
    name: input.name,
    lights: input.lights,
    ...(input.class ? { class: input.class } : {}),
  })
}

export async function searchForNewRemoteLights(deviceIds?: string[]): Promise<void> {
  let res: Response
  try {
    res = await fetch(`${SERVER_URL}/remote/lights`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceIds }),
    })
  } catch {
    throw new Error(`Could not reach the HeyHue server at ${SERVER_URL}. Is it running?`)
  }

  if (!res.ok) {
    const payload = await res.json().catch(() => ({}))
    throw new Error(payload.error ?? `Server responded ${res.status}`)
  }
}

export async function getNewRemoteLights(): Promise<NewLightsResult> {
  let res: Response
  try {
    res = await fetch(`${SERVER_URL}/remote/lights/new`)
  } catch {
    throw new Error(`Could not reach the HeyHue server at ${SERVER_URL}. Is it running?`)
  }

  const payload = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(payload.error ?? `Server responded ${res.status}`)
  }

  const { lastscan, ...rest } = payload as Record<string, { name?: string } | string>
  const lights = Object.entries(rest as Record<string, { name?: string }>).map(([id, light]) => ({
    id,
    name: light.name ?? `Light ${id}`,
  }))
  return { lights, lastScan: typeof lastscan === 'string' ? lastscan : 'none' }
}

export async function searchForNewRemoteSensors(): Promise<void> {
  let res: Response
  try {
    res = await fetch(`${SERVER_URL}/remote/sensors`, { method: 'POST' })
  } catch {
    throw new Error(`Could not reach the HeyHue server at ${SERVER_URL}. Is it running?`)
  }

  if (!res.ok) {
    const payload = await res.json().catch(() => ({}))
    throw new Error(payload.error ?? `Server responded ${res.status}`)
  }
}

export async function getNewRemoteSensors(): Promise<NewLightsResult> {
  let res: Response
  try {
    res = await fetch(`${SERVER_URL}/remote/sensors/new`)
  } catch {
    throw new Error(`Could not reach the HeyHue server at ${SERVER_URL}. Is it running?`)
  }

  const payload = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(payload.error ?? `Server responded ${res.status}`)
  }

  const { lastscan, ...rest } = payload as Record<string, { name?: string } | string>
  const sensors = Object.entries(rest as Record<string, { name?: string }>).map(([id, sensor]) => ({
    id,
    name: sensor.name ?? `Sensor ${id}`,
  }))
  return { lights: sensors, lastScan: typeof lastscan === 'string' ? lastscan : 'none' }
}

export async function getRemoteV2Resource<T = unknown>(
  resource: string,
  options?: { method?: HueV2Method; body?: unknown },
): Promise<T[]> {
  const { method = 'GET', body } = options ?? {}
  let res: Response
  try {
    res = await fetch(`${SERVER_URL}/remote/clip-v2/${resource}`, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new Error(`Could not reach the HeyHue server at ${SERVER_URL}. Is it running?`)
  }

  const payload = await res.json().catch(() => ({}))
  if (!res.ok || (payload.errors && payload.errors.length > 0)) {
    throw new Error(payload.errors?.[0]?.description ?? payload.error ?? `Server responded ${res.status}`)
  }
  return payload.data ?? []
}

export async function getRemoteAllV2Resources<T = unknown>(): Promise<T[]> {
  let res: Response
  try {
    res = await fetch(`${SERVER_URL}/remote/clip-v2-resource`)
  } catch {
    throw new Error(`Could not reach the HeyHue server at ${SERVER_URL}. Is it running?`)
  }

  const payload = await res.json().catch(() => ({}))
  if (!res.ok || (payload.errors && payload.errors.length > 0)) {
    throw new Error(payload.errors?.[0]?.description ?? payload.error ?? `Server responded ${res.status}`)
  }
  return payload.data ?? []
}

export async function getRemoteV1Resource(
  path: string,
  options?: { method?: HueV1Method; body?: unknown },
): Promise<unknown> {
  const { method = 'GET', body } = options ?? {}
  let res: Response
  try {
    res = await fetch(`${SERVER_URL}/remote/api-v1/${path}`, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new Error(`Could not reach the HeyHue server at ${SERVER_URL}. Is it running?`)
  }

  const payload = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(payload.error ?? `Server responded ${res.status}`)
  }
  return payload
}

export function getRemoteDeviceSoftwareUpdates(): Promise<DeviceSoftwareUpdate[]> {
  return getRemoteV2Resource<DeviceSoftwareUpdate>('device_software_update')
}

export function getRemoteDevicePower(): Promise<DevicePower[]> {
  return getRemoteV2Resource<DevicePower>('device_power')
}

export function getRemoteDevices(): Promise<Device[]> {
  return getRemoteV2Resource<Device>('device')
}
