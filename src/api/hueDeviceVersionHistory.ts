import { SERVER_URL } from './hueRemote'

export interface DeviceVersionHistoryEntry {
  deviceName: string | null
  modelId: string | null
  softwareVersion: string
  observedAt: number
}

export async function getDeviceVersionHistory(bridgeId: string, deviceId: string): Promise<DeviceVersionHistoryEntry[]> {
  const res = await fetch(`${SERVER_URL}/devices/${encodeURIComponent(deviceId)}/version-history?bridgeId=${encodeURIComponent(bridgeId)}`)
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Failed to load version history (HTTP ${res.status})`)
  return (await res.json()) as DeviceVersionHistoryEntry[]
}
