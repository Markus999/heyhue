import { SERVER_URL } from '../api/hueRemote'
import { clearOneShotHeyHueScenes, deactivateHeyHueScene, getHeyHueDriversStrict } from '../api/hueHeyHueScenes'
import { getBridgeGroups, getDevices, getV2Resource, resolveGroupLightIds, type BridgeGroup, type BridgeSource, type Device } from './bridgeSource'
import { musicSyncEngine } from './musicSyncEngine'

export interface ReleaseOptions {
  targetId?: string
  everyTarget?: boolean
  mode?: 'full' | 'tickersOnly'
}

interface ReleaseResponse {
  seq: number
  stoppedScenes: { sceneId: string; roomId: string }[]
  stoppedSessions: string[]
  stoppedForeignConfigs: string[]
  failures?: string[]
  warnings?: string[]
}

type StoppedScene = ReleaseResponse['stoppedScenes'][number]

export interface ReleaseOutcome {
  stoppedScenes: StoppedScene[]
}

async function stopTickersFromBrowser(
  source: BridgeSource,
  lightIds: string[],
  targetId: string | undefined,
  everyTarget: boolean,
  clearOneShot: boolean,
): Promise<StoppedScene[]> {
  const { active, oneShotTargetIds } = await getHeyHueDriversStrict()
  if (active.size === 0 && (!clearOneShot || oneShotTargetIds.length === 0)) return []
  const [rooms, zones, devices] = await Promise.all([getBridgeGroups(source, 'room'), getBridgeGroups(source, 'zone'), getDevices(source)])
  const wanted = new Set(lightIds)
  const drivesWanted = (activeTargetId: string): boolean => {
    if (everyTarget || activeTargetId === targetId) return true
    const rtype = rooms.some((g) => g.id === activeTargetId) ? 'room' : 'zone'
    return resolveGroupLightIds({ id: activeTargetId, rtype }, rooms, zones, devices).some((id) => wanted.has(id))
  }
  const ownTargetIds = new Set([...rooms, ...zones].map((g) => g.id))
  const toStop = [...active]
    .filter(([activeTargetId]) => ownTargetIds.has(activeTargetId) && drivesWanted(activeTargetId))
    .map(([roomId, sceneId]) => ({ sceneId, roomId }))
  const toClear = clearOneShot ? oneShotTargetIds.filter((id) => ownTargetIds.has(id) && drivesWanted(id)) : []
  await Promise.all([
    ...toStop.map(({ sceneId, roomId }) => deactivateHeyHueScene(sceneId, roomId)),
    ...(toClear.length > 0 ? [clearOneShotHeyHueScenes(toClear)] : []),
  ])
  return toStop
}

const RELEASE_FAILED = "Couldn't take over the lights from what was driving them"

async function releaseOnBackend(bridgeIp: string, lightIds: string[], targetId: string | undefined, mode: 'full' | 'tickersOnly'): Promise<ReleaseResponse> {
  const res = await fetch(`${SERVER_URL}/lights/release?ip=${encodeURIComponent(bridgeIp)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lightIds, targetId, mode }),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`${RELEASE_FAILED} (HTTP ${res.status}${text ? `: ${text.slice(0, 200)}` : ''})`)
  }
  const result = (await res.json()) as ReleaseResponse
  const failures = result.failures ?? []
  if (failures.length > 0) throw new Error(`${RELEASE_FAILED}: ${failures.join('; ')}`)
  const warnings = result.warnings ?? []
  if (warnings.length > 0) console.warn('[release] proceeding despite:', warnings.join('; '))
  return result
}

let releaseEpoch = 0

export function bumpReleaseEpoch(): void {
  releaseEpoch++
}

async function performRelease(source: BridgeSource, lightIds: string[], opts: ReleaseOptions): Promise<ReleaseOutcome> {
  const { targetId, everyTarget = false, mode = 'full' } = opts
  const yieldHuephoria = mode === 'full'

  if (source.kind === 'local' && lightIds.length > 0) {
    const result = await releaseOnBackend(source.bridgeIp, lightIds, targetId, mode)
    if (yieldHuephoria) await musicSyncEngine.yieldLights(lightIds, result.seq)
    const extra = everyTarget ? await stopTickersFromBrowser(source, [], undefined, true, yieldHuephoria) : []
    return { stoppedScenes: [...result.stoppedScenes, ...extra] }
  }
  if (yieldHuephoria) await musicSyncEngine.yieldLights(lightIds)
  if (source.kind === 'local' && !targetId && !everyTarget) return { stoppedScenes: [] }
  return { stoppedScenes: await stopTickersFromBrowser(source, lightIds, targetId, everyTarget, yieldHuephoria) }
}

export async function releaseLightsForChange(source: BridgeSource, lightIds: string[], opts: ReleaseOptions = {}): Promise<ReleaseOutcome> {
  try {
    return await performRelease(source, lightIds, opts)
  } finally {
    bumpReleaseEpoch()
  }
}

const RELEASE_THROTTLE_MS = 3000
const recentReleases = new Map<string, { at: number; epoch: number; done: Promise<ReleaseOutcome> }>()

export async function releaseLightsThrottled(
  source: BridgeSource,
  key: string,
  lightIds: string[],
  opts: ReleaseOptions = {},
): Promise<ReleaseOutcome | null> {
  const fullKey = `${source.kind === 'local' ? source.bridgeIp : 'remote'}|${key}`
  const now = Date.now()
  const recent = recentReleases.get(fullKey)
  if (recent && recent.epoch === releaseEpoch && now - recent.at < RELEASE_THROTTLE_MS) {
    await recent.done
    return null
  }
  const done = performRelease(source, lightIds, opts)
  recentReleases.set(fullKey, { at: now, epoch: releaseEpoch, done })
  try {
    return await done
  } catch (err) {
    if (recentReleases.get(fullKey)?.done === done) recentReleases.delete(fullKey)
    throw err
  }
}

export type ReleaseTargetType = 'room' | 'zone' | 'bridge_home'

export function isReleaseTargetType(rtype: string): rtype is ReleaseTargetType {
  return rtype === 'room' || rtype === 'zone' || rtype === 'bridge_home'
}

export async function resolveTargetLightIds(
  source: BridgeSource,
  targetId: string,
  targetType: ReleaseTargetType,
): Promise<string[]> {
  const [rooms, zones, devices] = await Promise.all([
    targetType === 'room' ? getBridgeGroups(source, 'room') : Promise.resolve<BridgeGroup[]>([]),
    targetType === 'zone' ? getBridgeGroups(source, 'zone') : Promise.resolve<BridgeGroup[]>([]),
    targetType === 'zone' ? Promise.resolve<Device[]>([]) : getDevices(source),
  ])
  return resolveGroupLightIds({ id: targetId, rtype: targetType }, rooms, zones, devices)
}

export async function resolveV1GroupForRelease(
  source: BridgeSource,
  v1GroupId: string,
  v1LightIds: string[],
): Promise<{ lightIds: string[]; targetId?: string }> {
  const [rooms, zones, lights] = await Promise.all([
    getBridgeGroups(source, 'room'),
    getBridgeGroups(source, 'zone'),
    getV2Resource(source, 'light') as Promise<{ id: string; id_v1?: string }[]>,
  ])
  const group = [...rooms, ...zones].find((g) => g.id_v1 === `/groups/${v1GroupId}`)
  const wanted = new Set(v1LightIds.map((id) => `/lights/${id}`))
  const lightIds = lights.filter((l) => l.id_v1 && wanted.has(l.id_v1)).map((l) => l.id)
  return { lightIds, targetId: group?.id }
}
