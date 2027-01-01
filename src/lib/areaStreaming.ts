import { startEntertainmentStream, stopEntertainmentStream } from '../api/hueEntertainmentStream'
import { setBridgeEntertainmentStreaming, type BridgeEntertainmentConfiguration, type BridgeSource } from './bridgeSource'
import { musicSyncEngine, type ChannelLightTarget } from './musicSyncEngine'

export async function startAreaStreaming(
  source: BridgeSource,
  config: BridgeEntertainmentConfiguration,
  channels: ChannelLightTarget[],
): Promise<void> {
  await setBridgeEntertainmentStreaming(source, config.id, 'start')
  if (source.kind !== 'local') return
  const lightIds = [...new Set(channels.flatMap((c) => c.lightIds))]
  let generation: string
  try {
    generation = await startEntertainmentStream(source.bridgeIp, config.id, lightIds)
  } catch (err) {
    await setBridgeEntertainmentStreaming(source, config.id, 'stop').catch(() => {})
    throw err
  }
  if (config.configuration_type === 'other') {
    musicSyncEngine.setSource(source)
    musicSyncEngine.setTarget(config.id, channels)
    if (musicSyncEngine.getState().activeConfigId === config.id && musicSyncEngine.startWithoutAudio()) return
  }
  const state = musicSyncEngine.getState()
  if (!state.capturing || state.activeConfigId !== config.id) return
  musicSyncEngine.setStreamGeneration(config.id, generation)
  musicSyncEngine.setDriveLights(true)
}

export async function stopAreaStreaming(source: BridgeSource, config: BridgeEntertainmentConfiguration): Promise<void> {
  const state = musicSyncEngine.getState()
  const driving = state.capturing && state.activeConfigId === config.id
  if (driving) musicSyncEngine.setDriveLights(false)
  try {
    await setBridgeEntertainmentStreaming(source, config.id, 'stop')
  } catch (err) {
    if (driving) musicSyncEngine.setDriveLights(state.driveLights)
    throw err
  }
  await stopEntertainmentStream(config.id)
}
