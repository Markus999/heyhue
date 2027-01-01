import { SERVER_URL } from './hueRemote'

export interface HomeLocation {
  lat: number
  lon: number
}

export interface Settings {
  eventLoggingEnabled: boolean
  homeLocation: HomeLocation | null
  timezone: string | null
  timeFormat: '24h' | '12h'
  newRelicEnabled: boolean
  newRelicLicenseKey: string
  newRelicAppName: string
  disabledActionModules: string[]
  actionModuleServiceConfig: Record<string, Record<string, string | boolean>>
  bridgeQueueMaxConcurrent: number
  bridgeQueueMinTimeMs: number
  telegramInboundError: string | null
}

export async function getSettings(): Promise<Settings> {
  const res = await fetch(`${SERVER_URL}/settings`)
  if (!res.ok) throw new Error(`Failed to load settings: ${res.status}`)
  return res.json()
}

export async function updateSettings(partial: Partial<Settings>): Promise<Settings> {
  const res = await fetch(`${SERVER_URL}/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(partial),
  })
  if (!res.ok) throw new Error(`Failed to update settings: ${res.status}`)
  return res.json()
}
