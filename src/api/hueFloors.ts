import { SERVER_URL } from './hueRemote'

export interface Floor {
  id: string
  bridgeId: string
  floorNumber: number
  createdAt: number
}

export async function listFloors(bridgeId: string): Promise<Floor[]> {
  const res = await fetch(`${SERVER_URL}/floors?bridgeId=${encodeURIComponent(bridgeId)}`)
  if (!res.ok) throw new Error(`Failed to load floors: ${res.status}`)
  const { floors } = await res.json()
  return floors
}

export async function createFloor(bridgeId: string, direction: 'above' | 'below'): Promise<Floor> {
  const res = await fetch(`${SERVER_URL}/floors`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ bridgeId, direction }),
  })
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Failed to create floor: ${res.status}`)
  return res.json()
}

export interface FloorPositionBasis {
  width: number
  height: number
}

export async function getFloorPositionBasis(bridgeId: string, floorNumber: number): Promise<FloorPositionBasis | null> {
  const res = await fetch(`${SERVER_URL}/floors/${floorNumber}/position-basis?bridgeId=${encodeURIComponent(bridgeId)}`)
  if (!res.ok) return null
  return res.json()
}

export async function setFloorPositionBasis(bridgeId: string, floorNumber: number, width: number, height: number): Promise<void> {
  await fetch(`${SERVER_URL}/floors/${floorNumber}/position-basis`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ bridgeId, width, height }),
  })
}
