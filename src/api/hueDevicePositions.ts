import { SERVER_URL } from './hueRemote'

export interface DevicePosition {
  deviceId: string
  x: number
  y: number
  z: number | null
  updatedAt: number
}

export async function listDevicePositions(): Promise<DevicePosition[]> {
  const res = await fetch(`${SERVER_URL}/device-positions`)
  if (!res.ok) throw new Error(`Failed to load device positions: ${res.status}`)
  const { positions } = await res.json()
  return positions
}

export async function setDevicePosition(deviceId: string, x: number, y: number): Promise<void> {
  const res = await fetch(`${SERVER_URL}/device-positions/${deviceId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ x, y }),
  })
  if (!res.ok) throw new Error(`Failed to save device position: ${res.status}`)
}

export async function setDeviceHeight(deviceId: string, z: number): Promise<void> {
  const res = await fetch(`${SERVER_URL}/device-positions/${deviceId}/z`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ z }),
  })
  if (!res.ok) throw new Error(`Failed to save device height: ${res.status}`)
}

export async function deleteDevicePosition(deviceId: string): Promise<void> {
  const res = await fetch(`${SERVER_URL}/device-positions/${deviceId}`, { method: 'DELETE' })
  if (!res.ok) throw new Error(`Failed to remove device position: ${res.status}`)
}
