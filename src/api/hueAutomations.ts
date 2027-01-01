import { SERVER_URL } from './hueRemote'

export type AutomationOperator = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte'

export interface EventstreamTrigger {
  type: 'eventstream'
  resourceType?: string
  resourceId?: string
  field: string
  operator: AutomationOperator
  value: string
  resourceName?: string
}

export type AutomationTrigger =
  | EventstreamTrigger
  | {
      type: 'webhook'
      slug: string
      secret: string
    }
  | {
      type: 'schedule-native'
      recurrenceDays: ('monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday')[]
      hour: number
      minute: number
      anchor?: 'sunrise' | 'sunset'
      anchorOffsetMinutes?: number
      jitterMinutes?: number
      endHour?: number
      endMinute?: number
      endAnchor?: 'sunrise' | 'sunset'
      endAnchorOffsetMinutes?: number
      endBehavior?: 'revert' | 'fadeOff'
      endFadeMinutes?: number
    }
  | {
      type: 'automation-gate'
      bridgeId: string
      behaviorInstanceId: string
      innerTrigger: EventstreamTrigger
    }

export type AutomationAction =
  | {
      type: 'setState'
      resourceType: string
      resourceId: string
      resourceIds?: string[]
      resourceName?: string
      body: Record<string, unknown>
      bridgeId?: string | null
    }
  | { type: 'webhook'; url: string; method?: string }
  | {
      type: 'module'
      moduleId: string
      config: Record<string, unknown>
    }

export interface ActionModuleConfigField {
  key: string
  label: string
  type: 'text' | 'secret' | 'url' | 'select' | 'boolean'
  placeholder?: string
  options?: string[]
  required?: boolean
  scope?: 'service' | 'automation'
}

export interface ActionModuleMetadata {
  id: string
  label: string
  setupHint?: string
  setupUrl?: string
  configSchema: ActionModuleConfigField[]
}

export async function listActionModules(): Promise<ActionModuleMetadata[]> {
  const res = await fetch(`${SERVER_URL}/action-modules`)
  if (!res.ok) throw new Error(`Failed to load action modules: ${res.status}`)
  const { modules } = await res.json()
  return modules
}

export interface Automation {
  id: string
  name: string
  enabled: boolean
  bridgeId: string | null
  trigger: AutomationTrigger
  action: AutomationAction
  createdAt: number
  updatedAt: number
  hueNative?: boolean
}

export interface AutomationInput {
  name: string
  enabled?: boolean
  bridgeId?: string | null
  trigger: AutomationTrigger
  action: AutomationAction
}

export const WEBHOOK_AUTH_USERNAME = 'heyhue'

export function webhookUrl(slug: string): string {
  return `${SERVER_URL}/webhooks/${slug}`
}

export function webhookCurlExample(trigger: Extract<AutomationTrigger, { type: 'webhook' }>): string {
  return `curl -u ${WEBHOOK_AUTH_USERNAME}:${trigger.secret} -X POST -H "Content-Type: application/json" -d '{}' ${webhookUrl(trigger.slug)}`
}

export async function listAutomations(): Promise<Automation[]> {
  const res = await fetch(`${SERVER_URL}/automations`)
  if (!res.ok) throw new Error(`Failed to load automations: ${res.status}`)
  const { automations } = await res.json()
  return automations
}

export async function createAutomation(input: AutomationInput): Promise<Automation> {
  const res = await fetch(`${SERVER_URL}/automations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!res.ok) {
    throw new Error((await res.json().catch(() => null))?.error ?? `Failed to create automation: ${res.status}`)
  }
  return res.json()
}

export async function setAutomationEnabled(id: string, enabled: boolean): Promise<Automation> {
  const res = await fetch(`${SERVER_URL}/automations/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  })
  if (!res.ok) throw new Error(`Failed to update automation: ${res.status}`)
  return res.json()
}

export async function updateAutomation(id: string, input: AutomationInput): Promise<Automation> {
  const res = await fetch(`${SERVER_URL}/automations/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!res.ok) {
    throw new Error((await res.json().catch(() => null))?.error ?? `Failed to update automation: ${res.status}`)
  }
  return res.json()
}

export async function deleteAutomation(id: string): Promise<void> {
  await fetch(`${SERVER_URL}/automations/${id}`, { method: 'DELETE' })
}

export async function testAutomation(id: string): Promise<void> {
  const res = await fetch(`${SERVER_URL}/automations/${id}/test`, { method: 'POST' })
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Test failed: ${res.status}`)
}
