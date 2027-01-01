import { SERVER_URL } from './hueRemote'

export interface LoggedEvent {
  id: number
  receivedAt: number
  resourceType: string | null
  resourceId: string | null
  raw: unknown
}

export interface ListLoggedEventsOptions {
  resourceType?: string
  search?: string
  sortKey?: 'receivedAt' | 'resourceType' | 'resourceId'
  sortDir?: 'asc' | 'desc'
  limit?: number
  offset?: number
}

export async function listLoggedEvents(
  options: ListLoggedEventsOptions = {},
): Promise<{ events: LoggedEvent[]; total: number; filteredTotal: number; resourceTypes: string[] }> {
  const params = new URLSearchParams()
  if (options.resourceType) params.set('resourceType', options.resourceType)
  if (options.search) params.set('search', options.search)
  if (options.sortKey) params.set('sortKey', options.sortKey)
  if (options.sortDir) params.set('sortDir', options.sortDir)
  if (options.limit !== undefined) params.set('limit', String(options.limit))
  if (options.offset !== undefined) params.set('offset', String(options.offset))
  const query = params.toString()
  const res = await fetch(`${SERVER_URL}/events${query ? `?${query}` : ''}`)
  if (!res.ok) throw new Error(`Failed to load logged events: ${res.status}`)
  return res.json()
}

export async function clearLoggedEvents(): Promise<void> {
  await fetch(`${SERVER_URL}/events`, { method: 'DELETE' })
}

export async function listEventResourceTypes(): Promise<string[]> {
  const res = await fetch(`${SERVER_URL}/events/resource-types`)
  if (!res.ok) throw new Error(`Failed to load event resource types: ${res.status}`)
  const { resourceTypes } = await res.json()
  return resourceTypes
}
