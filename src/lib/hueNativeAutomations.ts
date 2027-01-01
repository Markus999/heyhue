import type { Automation, AutomationInput } from '../api/hueAutomations'
import {
  createBridgeBehaviorInstance,
  getBridgeBehaviorInstances,
  getBridgeScenes,
  getV2Resource,
  type BridgeBehaviorInstance,
  type BridgeScene,
  type BridgeSource,
} from './bridgeSource'
import type { WeekdayName } from './automationSchedule'

export const HUE_SCHEDULE_SCRIPT_ID = '7238c707-8693-4f19-9095-ccdc1444d228'

interface HueScheduleConfiguration {
  what?: { group?: { rid: string; rtype: string }; recall?: { rid: string; rtype: string } }[]
  when_extended?: {
    recurrence_days?: string[]
    start_at?: { time_point?: { time?: { hour: number; minute: number } } }
  }
}

export function parseHueScheduleInstance(
  instance: BridgeBehaviorInstance,
  scenes: BridgeScene[],
  bridgeId: string | null,
): Automation | null {
  if (instance.script_id !== HUE_SCHEDULE_SCRIPT_ID) return null
  const config = instance.configuration as HueScheduleConfiguration | undefined
  const recall = config?.what?.[0]?.recall
  const time = config?.when_extended?.start_at?.time_point?.time
  const days = config?.when_extended?.recurrence_days
  if (!recall || recall.rtype !== 'scene' || !time || !days || days.length === 0) return null
  const scene = scenes.find((s) => s.id === recall.rid)
  return {
    id: instance.id,
    name: instance.metadata?.name ?? 'Hue automation',
    enabled: instance.enabled,
    bridgeId,
    trigger: { type: 'schedule-native', recurrenceDays: days as WeekdayName[], hour: time.hour, minute: time.minute },
    action: {
      type: 'setState',
      resourceType: 'scene',
      resourceId: recall.rid,
      resourceName: scene?.metadata?.name,
      body: { recall: { action: 'active' } },
      bridgeId,
    },
    createdAt: 0,
    updatedAt: 0,
    hueNative: true,
  }
}

export async function listHueScheduleAutomations(source: BridgeSource, bridgeId: string | null): Promise<Automation[]> {
  const [instances, scenes] = await Promise.all([getBridgeBehaviorInstances(source), getBridgeScenes(source)])
  const result: Automation[] = []
  for (const instance of instances) {
    const automation = parseHueScheduleInstance(instance, scenes, bridgeId)
    if (automation) result.push(automation)
  }
  return result
}

export function buildHueScheduleConfiguration(input: AutomationInput, scenes: BridgeScene[]): Record<string, unknown> | null {
  if (input.trigger.type !== 'schedule-native' || input.trigger.anchor) return null
  if (input.trigger.recurrenceDays.length === 0) return null
  if (input.trigger.endAnchor || input.trigger.endHour !== undefined) return null
  if (input.action.type !== 'setState' || input.action.resourceType !== 'scene') return null
  const { trigger, action } = input
  const scene = scenes.find((s) => s.id === action.resourceId)
  if (!scene?.group) return null
  return {
    what: [{ group: scene.group, recall: { rid: scene.id, rtype: 'scene' } }],
    when_extended: {
      recurrence_days: trigger.recurrenceDays,
      start_at: { time_point: { type: 'time', time: { hour: trigger.hour, minute: trigger.minute } } },
    },
    where: [{ group: scene.group }],
  }
}

export async function setHueScheduleInstance(
  source: BridgeSource,
  instanceId: string,
  name: string,
  enabled: boolean,
  configuration: Record<string, unknown>,
): Promise<void> {
  await getV2Resource(source, `behavior_instance/${instanceId}`, {
    method: 'PUT',
    body: { enabled, metadata: { name }, configuration },
  })
}

export async function createHueScheduleInstance(
  source: BridgeSource,
  name: string,
  enabled: boolean,
  configuration: Record<string, unknown>,
): Promise<string> {
  return createBridgeBehaviorInstance(source, {
    script_id: HUE_SCHEDULE_SCRIPT_ID,
    enabled,
    metadata: { name },
    configuration,
  })
}

export async function setHueAutomationEnabled(source: BridgeSource, instanceId: string, enabled: boolean): Promise<void> {
  await getV2Resource(source, `behavior_instance/${instanceId}`, { method: 'PUT', body: { enabled } })
}

export async function deleteHueAutomationInstance(source: BridgeSource, instanceId: string): Promise<void> {
  await getV2Resource(source, `behavior_instance/${instanceId}`, { method: 'DELETE' })
}
