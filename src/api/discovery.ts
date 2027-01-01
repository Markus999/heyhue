import { SERVER_URL } from './hueRemote'

export interface DiscoveredBridge {
  ip: string
  id: string
  name: string
  modelid?: string
}

export interface DiscoveryResult {
  bridges: DiscoveredBridge[]
  sawAnyResponse: boolean
}

export async function discoverLocalBridges(): Promise<DiscoveryResult> {
  let res: Response
  try {
    res = await fetch(`${SERVER_URL}/discover/local`)
  } catch {
    throw new Error(`Could not reach the HeyHue server at ${SERVER_URL}. Is it running?`)
  }

  const payload = await res.json()
  if (!res.ok) {
    throw new Error(payload.error ?? `Server responded ${res.status}`)
  }
  return { bridges: payload.bridges, sawAnyResponse: payload.sawAnyResponse }
}
