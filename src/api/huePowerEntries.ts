import { SERVER_URL } from './hueRemote'

export interface ManualPowerEntry {
  id: string
  name: string
  watts: number
  createdAt: number
}

export async function listManualPowerEntries(): Promise<ManualPowerEntry[]> {
  const res = await fetch(`${SERVER_URL}/manual-power-entries`)
  if (!res.ok) throw new Error(`Failed to load manual power entries: ${res.status}`)
  const { entries } = await res.json()
  return entries
}

export async function addManualPowerEntry(name: string, watts: number): Promise<ManualPowerEntry> {
  const res = await fetch(`${SERVER_URL}/manual-power-entries`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, watts }),
  })
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Failed to add manual power entry: ${res.status}`)
  return res.json()
}

export async function deleteManualPowerEntry(id: string): Promise<void> {
  const res = await fetch(`${SERVER_URL}/manual-power-entries/${id}`, { method: 'DELETE' })
  if (!res.ok) throw new Error(`Failed to remove manual power entry: ${res.status}`)
}
