import { SERVER_URL } from './hueRemote'
import type { LightDesign, Playlist } from '../lib/audioReactive'

export async function getLightDesigns(configId: string): Promise<LightDesign[]> {
  const res = await fetch(`${SERVER_URL}/light-designs/${encodeURIComponent(configId)}`)
  if (!res.ok) return []
  return (await res.json()) as LightDesign[]
}

export async function saveLightDesigns(configId: string, designs: LightDesign[]): Promise<void> {
  await fetch(`${SERVER_URL}/light-designs/${encodeURIComponent(configId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(designs),
  })
}

export async function getActiveDesignIds(configId: string): Promise<string[]> {
  const res = await fetch(`${SERVER_URL}/light-designs/${encodeURIComponent(configId)}/active`)
  if (!res.ok) return []
  return (await res.json()) as string[]
}

export async function saveActiveDesignIds(configId: string, designIds: string[]): Promise<void> {
  await fetch(`${SERVER_URL}/light-designs/${encodeURIComponent(configId)}/active`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(designIds),
  })
}

export async function getPlaylist(configId: string): Promise<Playlist | null> {
  const res = await fetch(`${SERVER_URL}/light-designs/${encodeURIComponent(configId)}/playlist`)
  if (!res.ok) return null
  return (await res.json()) as Playlist | null
}

export async function savePlaylist(configId: string, playlist: Playlist): Promise<void> {
  await fetch(`${SERVER_URL}/light-designs/${encodeURIComponent(configId)}/playlist`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(playlist),
  })
}

export async function deleteLightDesigns(configId: string): Promise<void> {
  await fetch(`${SERVER_URL}/light-designs/${encodeURIComponent(configId)}`, { method: 'DELETE' })
}
