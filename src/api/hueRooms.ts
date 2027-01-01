import { SERVER_URL } from './hueRemote'

export interface Room {
  id: string
  bridgeRoomId: string | null
  bridgeId: string | null
  floorId: string | null
  name: string
  lengthM: number
  widthM: number
  heightM: number | null
  x: number | null
  y: number | null
  vertices: { x: number; y: number }[] | null
  createdAt: number
  updatedAt: number
}

export interface RoomInput {
  name: string
  lengthM: number
  widthM: number
  heightM?: number | null
  vertices?: { x: number; y: number }[] | null
}

export async function listRooms(bridgeId?: string | null, floorId?: string | null): Promise<Room[]> {
  const params = new URLSearchParams()
  if (bridgeId) params.set('bridgeId', bridgeId)
  if (floorId !== undefined) params.set('floorId', floorId === null ? '0' : floorId)
  const query = params.toString() ? `?${params.toString()}` : ''
  const res = await fetch(`${SERVER_URL}/rooms${query}`)
  if (!res.ok) throw new Error(`Failed to load rooms: ${res.status}`)
  const { rooms } = await res.json()
  return rooms
}

export async function createRoom(
  input: RoomInput & { bridgeRoomId: string | null; bridgeId: string | null; floorId: string | null },
): Promise<Room> {
  const res = await fetch(`${SERVER_URL}/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Failed to create room: ${res.status}`)
  return res.json()
}

export async function updateRoom(id: string, input: RoomInput): Promise<Room> {
  const res = await fetch(`${SERVER_URL}/rooms/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Failed to update room: ${res.status}`)
  return res.json()
}

export async function updateRoomPosition(id: string, x: number, y: number): Promise<Room> {
  const res = await fetch(`${SERVER_URL}/rooms/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ x, y }),
  })
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Failed to save room position: ${res.status}`)
  return res.json()
}

export async function updateRoomBridgeLink(id: string, bridgeRoomId: string | null): Promise<Room> {
  const res = await fetch(`${SERVER_URL}/rooms/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ bridgeRoomId }),
  })
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Failed to change the linked bridge room: ${res.status}`)
  return res.json()
}

export async function updateRoomShape(
  id: string,
  input: { vertices: { x: number; y: number }[] | null; lengthM: number; widthM: number; x: number; y: number },
): Promise<Room> {
  const res = await fetch(`${SERVER_URL}/rooms/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Failed to save room shape: ${res.status}`)
  return res.json()
}

export async function deleteRoom(id: string, deviceIds: string[] = []): Promise<void> {
  await fetch(`${SERVER_URL}/rooms/${id}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceIds }),
  })
}
