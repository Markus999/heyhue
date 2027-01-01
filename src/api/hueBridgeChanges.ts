import { SERVER_URL } from './hueRemote'

export interface BridgeVersionChange {
  deviceId: string
  deviceName: string | null
  modelId: string | null
  softwareVersion: string
  observedAt: number
}

export interface BridgeChangesSummary {
  versionChanges: BridgeVersionChange[]
  endpointsChanged: boolean
}

export async function checkForBridgeChanges(bridgeId: string): Promise<BridgeChangesSummary> {
  const res = await fetch(`${SERVER_URL}/bridges/${encodeURIComponent(bridgeId)}/check-for-changes`, { method: 'POST' })
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Failed to check for changes (HTTP ${res.status})`)
  return (await res.json()) as BridgeChangesSummary
}

export async function acknowledgeBridgeChanges(bridgeId: string): Promise<void> {
  await fetch(`${SERVER_URL}/bridges/${encodeURIComponent(bridgeId)}/acknowledge-changes`, { method: 'POST' })
}
