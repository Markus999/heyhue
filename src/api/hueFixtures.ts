import { SERVER_URL } from './hueRemote'

export interface Fixture {
  id: string
  roomId: string
  name: string
  memberDeviceIds: string[]
  updatedAt: number
}

export async function listFixtures(roomId?: string): Promise<Fixture[]> {
  const res = await fetch(`${SERVER_URL}/fixtures${roomId ? `?roomId=${encodeURIComponent(roomId)}` : ''}`)
  if (!res.ok) throw new Error(`Failed to load fixtures: ${res.status}`)
  const { fixtures } = await res.json()
  return fixtures
}

export async function createFixture(roomId: string, name: string, memberDeviceIds: string[]): Promise<Fixture> {
  const res = await fetch(`${SERVER_URL}/fixtures`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ roomId, name, memberDeviceIds }),
  })
  if (!res.ok) throw new Error(`Failed to create fixture: ${res.status}`)
  return res.json()
}

export async function renameFixture(id: string, name: string): Promise<Fixture> {
  const res = await fetch(`${SERVER_URL}/fixtures/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  })
  if (!res.ok) throw new Error(`Failed to rename fixture: ${res.status}`)
  return res.json()
}

export async function deleteFixture(id: string): Promise<void> {
  const res = await fetch(`${SERVER_URL}/fixtures/${id}`, { method: 'DELETE' })
  if (!res.ok) throw new Error(`Failed to remove fixture: ${res.status}`)
}
