import { useEffect, useRef, useState, type FormEvent } from 'react'
import type {
  ActionModuleMetadata,
  Automation,
  AutomationAction,
  AutomationInput,
  AutomationOperator,
  AutomationTrigger,
  EventstreamTrigger,
} from '../api/hueAutomations'
import { listActionModules, webhookCurlExample, webhookUrl as buildWebhookTriggerUrl } from '../api/hueAutomations'
import { CopyButton } from './CopyButton'
import { listEventResourceTypes } from '../api/hueEvents'
import { getSettings, type Settings } from '../api/hueSettings'
import {
  createBridgeGroup,
  getBridgeBehaviorInstances,
  getBridgeBehaviorScripts,
  getBridgeGroups,
  getBridgeLights,
  getBridgeScenes,
  getCurrentBridgeId,
  getDevices,
  getV2Resource,
  resolveGroupLightIds,
  type BridgeBehaviorInstance,
  type BridgeGroup,
  type BridgeLightRef,
  type BridgeScene,
  type BridgeSource,
  type Device,
} from '../lib/bridgeSource'
import { reconcileSceneFamilies, type SceneFamily } from '../api/hueSceneFamilies'
import { WEEKDAY_OPTIONS, type WeekdayName } from '../lib/automationSchedule'
import { rgbToXy, xyToRgb } from '../lib/sceneColor'
import { formatTime } from '../lib/switchTimeBased'
import { ColorModePicker, type RgbColor } from './ColorModePicker'
import { ScenePicker } from './ScenePicker'
import { CreateZoneDialog } from './SwitchButtonDialogs'
import { TimeSlotPicker } from './TimeSlotPicker'

interface AutomationFormProps {
  source: BridgeSource
  editing?: Automation | null
  onClose: () => void
  onSubmit: (input: AutomationInput) => Promise<void>
  onRequestServiceSettings: () => void
  onRequestDelete?: () => void
}

const OPERATORS: { value: AutomationOperator; label: string }[] = [
  { value: 'eq', label: '= equals' },
  { value: 'neq', label: '≠ not equals' },
  { value: 'gt', label: '> greater than' },
  { value: 'gte', label: '≥ greater or equal' },
  { value: 'lt', label: '< less than' },
  { value: 'lte', label: '≤ less or equal' },
]

interface EventstreamFieldsState {
  resourceType: string
  resourceId: string
  field: string
  operator: AutomationOperator
  value: string
}

const EMPTY_EVENTSTREAM_FIELDS: EventstreamFieldsState = {
  resourceType: '',
  resourceId: '',
  field: '',
  operator: 'eq',
  value: '',
}

function toEventstreamTrigger(fields: EventstreamFieldsState): EventstreamTrigger {
  return {
    type: 'eventstream',
    resourceType: fields.resourceType.trim() || undefined,
    resourceId: fields.resourceId.trim() || undefined,
    field: fields.field.trim(),
    operator: fields.operator,
    value: fields.value,
  }
}

function eventstreamFieldsFromTrigger(trigger: EventstreamTrigger): EventstreamFieldsState {
  return {
    resourceType: trigger.resourceType ?? '',
    resourceId: trigger.resourceId ?? '',
    field: trigger.field,
    operator: trigger.operator,
    value: trigger.value,
  }
}

const RESOURCE_TYPE_DATALIST_ID = 'automation-known-resource-types'

function resourceIdCandidates(
  resourceType: string,
  devices: Device[],
  rooms: BridgeGroup[],
  zones: BridgeGroup[],
  scenes: BridgeScene[],
): StateTarget[] {
  const type = resourceType.trim()
  if (!type) return []
  if (type === 'room') return rooms.map((r) => ({ id: r.id, label: r.metadata?.name ?? r.id }))
  if (type === 'zone') return zones.map((z) => ({ id: z.id, label: z.metadata?.name ?? z.id }))
  if (type === 'scene') return scenes.map((s) => ({ id: s.id, label: s.metadata?.name ?? s.id }))
  if (type === 'device') return devices.map((d) => ({ id: d.id, label: d.metadata?.name ?? d.id }))
  if (type === 'grouped_light') {
    const candidates: StateTarget[] = []
    for (const group of [...rooms, ...zones]) {
      const service = group.services?.find((s) => s.rtype === 'grouped_light')
      if (service) candidates.push({ id: service.rid, label: group.metadata?.name ?? group.id })
    }
    return candidates
  }
  const roomNameByDeviceId = new Map<string, string>()
  for (const room of rooms) {
    const roomName = room.metadata?.name ?? room.id
    for (const child of room.children ?? []) {
      if (child.rtype === 'device') roomNameByDeviceId.set(child.rid, roomName)
    }
  }
  const candidates: StateTarget[] = []
  for (const device of devices) {
    const service = device.services?.find((s) => s.rtype === type)
    if (!service) continue
    const deviceName = device.metadata?.name ?? device.id
    const roomName = roomNameByDeviceId.get(device.id)
    candidates.push({ id: service.rid, label: roomName ? `${deviceName} (${roomName})` : deviceName })
  }
  return candidates
}

function resolveResourceName(
  resourceType: string | undefined,
  resourceId: string | undefined,
  devices: Device[],
  rooms: BridgeGroup[],
  zones: BridgeGroup[],
  scenes: BridgeScene[],
): string | undefined {
  if (!resourceType || !resourceId) return undefined
  return resourceIdCandidates(resourceType, devices, rooms, zones, scenes).find((c) => c.id === resourceId)?.label
}

function EventstreamFields({
  idPrefix,
  fields,
  onChange,
  resourceCandidates,
}: {
  idPrefix: string
  fields: EventstreamFieldsState
  onChange: (next: EventstreamFieldsState) => void
  resourceCandidates: StateTarget[]
}) {
  return (
    <>
      <label className="field">
        <span>Resource type</span>
        <input
          type="text"
          name={`${idPrefix}-resource-type`}
          list={RESOURCE_TYPE_DATALIST_ID}
          value={fields.resourceType}
          onChange={(e) => onChange({ ...fields, resourceType: e.target.value })}
          placeholder="eg. motion"
        />
      </label>
      <label className="field">
        <span>Resource id</span>
        <input
          type="text"
          name={`${idPrefix}-resource-id`}
          value={fields.resourceId}
          onChange={(e) => onChange({ ...fields, resourceId: e.target.value })}
          placeholder="eg. device id"
        />
      </label>
      {resourceCandidates.length > 0 && (
        <label className="field">
          <span>Or pick a known {fields.resourceType}</span>
          <select
            name={`${idPrefix}-resource-id-picker`}
            value=""
            onChange={(e) => {
              if (e.target.value) onChange({ ...fields, resourceId: e.target.value })
            }}
          >
            <option value="" disabled>
              Choose by name…
            </option>
            {resourceCandidates.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="field">
        <span>Field</span>
        <input
          type="text"
          name={`${idPrefix}-field`}
          value={fields.field}
          onChange={(e) => onChange({ ...fields, field: e.target.value })}
          placeholder="eg. motion.motion"
          required
        />
      </label>
      <label className="field">
        <span>Operator</span>
        <select name={`${idPrefix}-operator`} value={fields.operator} onChange={(e) => onChange({ ...fields, operator: e.target.value as AutomationOperator })}>
          {OPERATORS.map((op) => (
            <option key={op.value} value={op.value}>
              {op.label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Value</span>
        <input
          type="text"
          name={`${idPrefix}-value`}
          value={fields.value}
          onChange={(e) => onChange({ ...fields, value: e.target.value })}
          placeholder="true"
          required
        />
      </label>
    </>
  )
}

function behaviorInstanceLabel(instance: BridgeBehaviorInstance, scriptNames: Map<string, string>): string {
  return instance.metadata?.name ?? scriptNames.get(instance.script_id) ?? `Automation ${instance.id.slice(0, 8)}`
}

interface StateTarget {
  id: string
  label: string
}

type SetStateTargetMode = 'lights' | 'plugs'
const SET_STATE_TARGET_MODE_LABELS: Record<SetStateTargetMode, string> = { lights: 'Group(s)/Light(s)', plugs: 'Smart Plug(s)' }

interface LightsTargetState {
  allLamps: boolean
  roomIds: string[]
  lightIdsByRoom: Record<string, string[]>
  existingZoneId: string
}

const EMPTY_LIGHTS_TARGET: LightsTargetState = {
  allLamps: false,
  roomIds: [],
  lightIdsByRoom: {},
  existingZoneId: '',
}

function individualLightsSingleRoomIds(state: LightsTargetState): string[] | null {
  if (state.allLamps || state.existingZoneId || state.roomIds.length > 0) return null
  const roomsWithLights = Object.entries(state.lightIdsByRoom).filter(([, ids]) => ids.length > 0)
  if (roomsWithLights.length !== 1) return null
  return roomsWithLights[0][1]
}

function totalLightsTargetCount(state: LightsTargetState): number {
  return state.roomIds.length + Object.values(state.lightIdsByRoom).reduce((sum, ids) => sum + ids.length, 0)
}

function needsZoneForLightsTarget(state: LightsTargetState): boolean {
  if (state.allLamps || state.existingZoneId) return false
  if (individualLightsSingleRoomIds(state)) return false
  return totalLightsTargetCount(state) > 1
}

function resolveLightsTargetLightIds(state: LightsTargetState, rooms: BridgeGroup[], zones: BridgeGroup[], devices: Device[]): string[] {
  if (state.allLamps) return resolveGroupLightIds({ id: '', rtype: 'bridge_home' }, rooms, zones, devices)
  if (state.existingZoneId) return resolveGroupLightIds({ id: state.existingZoneId, rtype: 'zone' }, rooms, zones, devices)
  const ids = new Set<string>()
  for (const roomIds of Object.values(state.lightIdsByRoom)) for (const id of roomIds) ids.add(id)
  for (const roomId of state.roomIds) {
    for (const id of resolveGroupLightIds({ id: roomId, rtype: 'room' }, rooms, zones, devices)) ids.add(id)
  }
  return [...ids]
}

function lightsTargetOffersSceneMode(state: LightsTargetState): boolean {
  if (individualLightsSingleRoomIds(state)) return false
  return state.allLamps || Boolean(state.existingZoneId) || state.roomIds.length > 0 || needsZoneForLightsTarget(state)
}

function describeLightsTargetLabel(
  state: LightsTargetState,
  rooms: BridgeGroup[],
  zones: BridgeGroup[],
  lightIds: string[],
  lights: BridgeLightRef[],
): string {
  if (state.allLamps) return 'All lamps'
  if (state.existingZoneId) return zones.find((z) => z.id === state.existingZoneId)?.metadata?.name ?? state.existingZoneId
  const onlyWholeRoom = state.roomIds.length === 1 && Object.values(state.lightIdsByRoom).every((ids) => ids.length === 0)
  if (onlyWholeRoom) return rooms.find((r) => r.id === state.roomIds[0])?.metadata?.name ?? state.roomIds[0]
  const names = lightIds.map((id) => lights.find((l) => l.id === id)?.metadata?.name ?? id)
  return names.length <= 4 ? names.join(', ') : `${names.length} lights`
}

function findMatchingExistingZone(state: LightsTargetState, rooms: BridgeGroup[], zones: BridgeGroup[], devices: Device[]): string | null {
  const targetIds = new Set(resolveLightsTargetLightIds(state, rooms, zones, devices))
  if (targetIds.size === 0) return null
  for (const zone of zones) {
    const zoneIds = resolveGroupLightIds({ id: zone.id, rtype: 'zone' }, rooms, zones, devices)
    if (zoneIds.length !== targetIds.size) continue
    if (zoneIds.every((id) => targetIds.has(id))) return zone.id
  }
  return null
}

interface PlugPowerState {
  power: 'on' | 'off'
}

const DEFAULT_PLUG_POWER_STATE: PlugPowerState = { power: 'on' }

function plugPowerStateToBody(state: PlugPowerState): Record<string, unknown> {
  return { on: { on: state.power === 'on' } }
}

function plugPowerStateFromBody(body: Record<string, unknown>): PlugPowerState {
  const on = body.on as { on?: boolean } | undefined
  return { power: on?.on === false ? 'off' : 'on' }
}

function ActionModuleFields({
  module,
  config,
  onChange,
  needsServiceSetup,
  onConfigureService,
}: {
  module: ActionModuleMetadata
  config: Record<string, string | boolean>
  onChange: (next: Record<string, string | boolean>) => void
  needsServiceSetup: boolean
  onConfigureService: () => void
}) {
  const automationFields = module.configSchema.filter((field) => field.scope !== 'service')
  return (
    <>
      {automationFields.map((field) =>
        field.type === 'boolean' ? (
          <label className="checkbox-row" key={field.key}>
            <input
              type="checkbox"
              name={`add-automation-module-${module.id}-${field.key}`}
              checked={Boolean(config[field.key])}
              onChange={(e) => onChange({ ...config, [field.key]: e.target.checked })}
            />
            {field.label}
          </label>
        ) : field.type === 'select' ? (
          <label className="field" key={field.key}>
            <span>{field.label}</span>
            <select
              name={`add-automation-module-${module.id}-${field.key}`}
              value={(config[field.key] as string) ?? ''}
              onChange={(e) => onChange({ ...config, [field.key]: e.target.value })}
              required={field.required}
            >
              <option value="" disabled>
                Choose…
              </option>
              {(field.options ?? []).map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label className="field" key={field.key}>
            <span>{field.label}</span>
            <input
              type={field.type === 'secret' ? 'password' : field.type === 'url' ? 'url' : 'text'}
              name={`add-automation-module-${module.id}-${field.key}`}
              value={(config[field.key] as string) ?? ''}
              onChange={(e) => onChange({ ...config, [field.key]: e.target.value })}
              placeholder={field.placeholder}
              required={field.required}
            />
          </label>
        ),
      )}
      {needsServiceSetup && (
        <p className="field-hint">
          Missing its own setup still --{' '}
          <button type="button" className="link-button" onClick={onConfigureService}>
            configure {module.label} in Settings →
          </button>
        </p>
      )}
    </>
  )
}

export function AutomationForm({
  source,
  editing,
  onClose,
  onSubmit,
  onRequestServiceSettings,
  onRequestDelete,
}: AutomationFormProps) {
  const [activeStep, setActiveStep] = useState<'condition' | 'action'>('condition')

  const editingRef = useRef(editing)
  useEffect(() => {
    editingRef.current = editing
  })

  const [name, setName] = useState('')

  const [triggerType, setTriggerType] = useState<AutomationTrigger['type']>('eventstream')
  const [eventstreamFields, setEventstreamFields] = useState<EventstreamFieldsState>(EMPTY_EVENTSTREAM_FIELDS)
  const [webhookSlug, setWebhookSlug] = useState('')
  const [webhookSecret, setWebhookSecret] = useState('')
  const [scheduleDays, setScheduleDays] = useState<Set<WeekdayName>>(new Set())
  const [scheduleTimeMode, setScheduleTimeMode] = useState<'fixed' | 'sunrise' | 'sunset'>('fixed')
  const [scheduleTime, setScheduleTime] = useState('')
  const [scheduleAnchorOffsetMinutes, setScheduleAnchorOffsetMinutes] = useState('')
  const [jitterMinutes, setJitterMinutes] = useState('')
  const [scheduleTimePickerOpen, setScheduleTimePickerOpen] = useState(false)
  const [endTimeEnabled, setEndTimeEnabled] = useState(false)
  const [endScheduleTimeMode, setEndScheduleTimeMode] = useState<'fixed' | 'sunrise' | 'sunset'>('fixed')
  const [endScheduleTime, setEndScheduleTime] = useState('')
  const [endBehavior, setEndBehavior] = useState<'revert' | 'fadeOff'>('revert')
  const [endFadeMinutes, setEndFadeMinutes] = useState('5')
  const [endScheduleAnchorOffsetMinutes, setEndScheduleAnchorOffsetMinutes] = useState('')
  const [endScheduleTimePickerOpen, setEndScheduleTimePickerOpen] = useState(false)
  const [timeFormat, setTimeFormat] = useState<Settings['timeFormat']>('24h')
  const [disabledActionModules, setDisabledActionModules] = useState<string[]>([])
  const [actionModuleServiceConfig, setActionModuleServiceConfig] = useState<Record<string, Record<string, string | boolean>>>({})
  const [gateInnerFields, setGateInnerFields] = useState<EventstreamFieldsState>(EMPTY_EVENTSTREAM_FIELDS)

  const [gateBridgeId, setGateBridgeId] = useState<string | null>(null)
  const [gateInstances, setGateInstances] = useState<BridgeBehaviorInstance[]>([])
  const [gateInstanceId, setGateInstanceId] = useState('')
  const [gateLoading, setGateLoading] = useState(false)
  const [gateLoadError, setGateLoadError] = useState<string | null>(null)
  const [scriptNames, setScriptNames] = useState<Map<string, string>>(new Map())

  const [actionType, setActionType] = useState<string>('webhook')
  const [webhookUrl, setWebhookUrl] = useState('')

  const [setStateTargetMode, setSetStateTargetModeState] = useState<SetStateTargetMode>('lights')
  const [lightsTarget, setLightsTarget] = useState<LightsTargetState>(EMPTY_LIGHTS_TARGET)
  const [expandedLightsRoomIds, setExpandedLightsRoomIds] = useState<Set<string>>(new Set())
  const [plugLightId, setPlugLightId] = useState('')
  const [plugPowerState, setPlugPowerState] = useState<PlugPowerState>(DEFAULT_PLUG_POWER_STATE)
  const [lightsActionColor, setLightsActionColor] = useState<RgbColor>({ r: 255, g: 255, b: 255 })
  const [lightsActionBrightness, setLightsActionBrightness] = useState(100)
  const [lightsSceneId, setLightsSceneId] = useState<string | null>(null)
  const [lightsActionMode, setLightsActionMode] = useState<'color' | 'scene'>('scene')

  const [setStateRooms, setSetStateRooms] = useState<BridgeGroup[]>([])
  const [setStateZones, setSetStateZones] = useState<BridgeGroup[]>([])
  const [setStateLights, setSetStateLights] = useState<BridgeLightRef[]>([])
  const [setStateDevices, setSetStateDevices] = useState<Device[]>([])
  const [setStateScenes, setSetStateScenes] = useState<BridgeScene[]>([])
  const [setStateSceneFamilies, setSetStateSceneFamilies] = useState<SceneFamily[]>([])
  const [setStateBridgeHomeResourceId, setSetStateBridgeHomeResourceId] = useState<string | null>(null)
  const [setStateBridgeId, setSetStateBridgeId] = useState<string | null>(null)
  const [setStateDataLoaded, setSetStateDataLoaded] = useState(false)
  const [setStateDataLoading, setSetStateDataLoading] = useState(false)
  const [setStateDataError, setSetStateDataError] = useState<string | null>(null)

  const [creatingZone, setCreatingZone] = useState(false)
  const [zoneCreationOpen, setZoneCreationOpen] = useState(false)
  const [zoneError, setZoneError] = useState<string | null>(null)

  const [actionModules, setActionModules] = useState<ActionModuleMetadata[]>([])
  const [actionModulesLoading, setActionModulesLoading] = useState(false)
  const [actionModulesError, setActionModulesError] = useState<string | null>(null)
  const [moduleConfig, setModuleConfig] = useState<Record<string, string | boolean>>({})
  const visibleActionModules = actionModules.filter(
    (module) => module.id === actionType || !disabledActionModules.includes(module.id),
  )
  const selectedActionModule = actionModules.find((module) => module.id === actionType) ?? null
  const selectedModuleNeedsServiceSetup = Boolean(
    selectedActionModule?.configSchema.some(
      (field) =>
        field.scope === 'service' &&
        field.required &&
        !String(actionModuleServiceConfig[selectedActionModule.id]?.[field.key] ?? '').trim(),
    ),
  )

  const [knownResourceTypes, setKnownResourceTypes] = useState<string[]>([])

  const [triggerDevices, setTriggerDevices] = useState<Device[]>([])
  const [triggerRooms, setTriggerRooms] = useState<BridgeGroup[]>([])
  const [triggerZones, setTriggerZones] = useState<BridgeGroup[]>([])
  const [triggerScenes, setTriggerScenes] = useState<BridgeScene[]>([])

  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const editing = editingRef.current
    // oxlint-disable-next-line react/set-state-in-effect -- initializing the form once on mount is intentional here -- from `editing` when editing, blank otherwise
    setName(editing?.name ?? '')
    setTriggerType(editing?.trigger.type ?? 'eventstream')
    setEventstreamFields(editing?.trigger.type === 'eventstream' ? eventstreamFieldsFromTrigger(editing.trigger) : EMPTY_EVENTSTREAM_FIELDS)
    setWebhookSlug(editing?.trigger.type === 'webhook' ? editing.trigger.slug : '')
    setWebhookSecret(editing?.trigger.type === 'webhook' ? editing.trigger.secret : '')
    {
      const scheduleTrigger = editing?.trigger.type === 'schedule-native' ? editing.trigger : null
      setScheduleDays(new Set(scheduleTrigger?.recurrenceDays ?? []))
      setScheduleTimeMode(scheduleTrigger?.anchor ?? 'fixed')
      setScheduleTime(
        scheduleTrigger?.anchor || !scheduleTrigger
          ? ''
          : `${String(scheduleTrigger.hour).padStart(2, '0')}:${String(scheduleTrigger.minute).padStart(2, '0')}`,
      )
      setScheduleAnchorOffsetMinutes(scheduleTrigger?.anchor ? String(scheduleTrigger.anchorOffsetMinutes ?? 0) : '')
      const hasEnd = Boolean(scheduleTrigger?.endAnchor) || (scheduleTrigger?.endHour !== undefined && scheduleTrigger?.endMinute !== undefined)
      setEndTimeEnabled(hasEnd)
      setEndScheduleTimeMode(scheduleTrigger?.endAnchor ?? 'fixed')
      setEndScheduleTime(
        !hasEnd || !scheduleTrigger || scheduleTrigger.endAnchor
          ? ''
          : `${String(scheduleTrigger.endHour).padStart(2, '0')}:${String(scheduleTrigger.endMinute).padStart(2, '0')}`,
      )
      setEndScheduleAnchorOffsetMinutes(scheduleTrigger?.endAnchor ? String(scheduleTrigger.endAnchorOffsetMinutes ?? 0) : '')
      setEndBehavior(scheduleTrigger?.endBehavior ?? 'revert')
      setEndFadeMinutes(scheduleTrigger?.endFadeMinutes !== undefined ? String(scheduleTrigger.endFadeMinutes) : '5')
    }
    setJitterMinutes(
      editing?.trigger.type === 'schedule-native' && editing.trigger.jitterMinutes !== undefined ? String(editing.trigger.jitterMinutes) : '',
    )
    setGateInnerFields(
      editing?.trigger.type === 'automation-gate' ? eventstreamFieldsFromTrigger(editing.trigger.innerTrigger) : EMPTY_EVENTSTREAM_FIELDS,
    )
    setGateBridgeId(editing?.trigger.type === 'automation-gate' ? editing.trigger.bridgeId : null)
    setGateInstances([])
    setGateInstanceId(editing?.trigger.type === 'automation-gate' ? editing.trigger.behaviorInstanceId : '')
    setGateLoadError(null)
    gateFetchStartedRef.current = false
    setScriptNames(new Map())
    setActionType(editing?.action.type === 'module' ? editing.action.moduleId : (editing?.action.type ?? 'webhook'))
    setWebhookUrl(editing?.action.type === 'webhook' ? editing.action.url : '')
    {
      const action = editing?.action
      setSetStateTargetModeState(action?.type === 'setState' && action.resourceType === 'light' ? 'plugs' : 'lights')
      setLightsTarget(EMPTY_LIGHTS_TARGET)
      setExpandedLightsRoomIds(new Set())
      setPlugLightId(action?.type === 'setState' && action.resourceType === 'light' ? action.resourceId : '')
      setPlugPowerState(action?.type === 'setState' ? plugPowerStateFromBody(action.body) : DEFAULT_PLUG_POWER_STATE)
      setLightsActionColor({ r: 255, g: 255, b: 255 })
      setLightsActionBrightness(100)
      setLightsSceneId(null)
    }
    setSetStateRooms([])
    setSetStateZones([])
    setSetStateLights([])
    setSetStateDevices([])
    setSetStateScenes([])
    setSetStateSceneFamilies([])
    setSetStateBridgeHomeResourceId(null)
    setSetStateBridgeId(null)
    setSetStateDataLoaded(false)
    setSetStateDataLoading(false)
    setSetStateDataError(null)
    setStateFetchStartedRef.current = false
    setCreatingZone(false)
    setZoneCreationOpen(false)
    setZoneError(null)
    setActionModules([])
    setActionModulesError(null)
    actionModulesStartedRef.current = false
    setModuleConfig(editing?.action.type === 'module' ? (editing.action.config as Record<string, string | boolean>) : {})
    setError(null)
  }, [])

  useEffect(() => {
    let cancelled = false
    void listEventResourceTypes()
      .then((types) => {
        if (!cancelled) setKnownResourceTypes(types)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void getSettings()
      .then((settings) => {
        if (cancelled) return
        setTimeFormat(settings.timeFormat)
        setDisabledActionModules(settings.disabledActionModules ?? [])
        setActionModuleServiceConfig(settings.actionModuleServiceConfig ?? {})
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void Promise.all([getDevices(source), getBridgeGroups(source, 'room'), getBridgeGroups(source, 'zone'), getBridgeScenes(source)])
      .then(([devices, rooms, zones, scenes]) => {
        if (cancelled) return
        setTriggerDevices(devices)
        setTriggerRooms(rooms)
        setTriggerZones(zones)
        setTriggerScenes(scenes)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [source])

  const actionModulesStartedRef = useRef(false)
  useEffect(() => {
    if (actionModulesStartedRef.current) return
    // oxlint-disable-next-line react/immutability
    actionModulesStartedRef.current = true
    let cancelled = false
    setActionModulesLoading(true)
    setActionModulesError(null)
    void (async () => {
      try {
        const modules = await listActionModules()
        if (!cancelled) setActionModules(modules)
      } catch (err) {
        if (!cancelled) setActionModulesError(err instanceof Error ? err.message : 'Failed to load action modules.')
      } finally {
        if (!cancelled) setActionModulesLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const gateFetchStartedRef = useRef(false)
  useEffect(() => {
    if (triggerType !== 'automation-gate' || gateInstances.length > 0 || gateFetchStartedRef.current) return
    // oxlint-disable-next-line react/immutability
    gateFetchStartedRef.current = true
    let cancelled = false
    setGateLoading(true)
    setGateLoadError(null)
    void (async () => {
      try {
        const [bridgeId, instances, scripts] = await Promise.all([
          getCurrentBridgeId(source),
          getBridgeBehaviorInstances(source),
          getBridgeBehaviorScripts(source),
        ])
        if (cancelled) return
        setGateBridgeId((prev) => prev ?? bridgeId)
        setGateInstances(instances)
        setScriptNames(new Map(scripts.map((s) => [s.id, s.metadata?.name ?? s.id])))
        if (instances.length > 0 && !gateInstanceId) setGateInstanceId(instances[0].id)
      } catch (err) {
        if (!cancelled) setGateLoadError(err instanceof Error ? err.message : 'Failed to load bridge automations.')
      } finally {
        if (!cancelled) setGateLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [triggerType, source, gateInstances.length, gateInstanceId])

  const setStateFetchStartedRef = useRef(false)
  useEffect(() => {
    if (actionType !== 'setState' || setStateDataLoaded || setStateFetchStartedRef.current) return
    // oxlint-disable-next-line react/immutability
    setStateFetchStartedRef.current = true
    let cancelled = false
    setSetStateDataLoading(true)
    setSetStateDataError(null)
    void (async () => {
      try {
        const [rooms, zones, lights, devices, bridgeHomes, scenes, bridgeId] = await Promise.all([
          getBridgeGroups(source, 'room'),
          getBridgeGroups(source, 'zone'),
          getBridgeLights(source),
          getDevices(source),
          getV2Resource(source, 'bridge_home') as Promise<{ id: string; services?: { rid: string; rtype: string }[] }[]>,
          getBridgeScenes(source),
          getCurrentBridgeId(source),
        ])
        if (cancelled) return
        setSetStateRooms(rooms)
        setSetStateZones(zones)
        setSetStateLights(lights)
        setSetStateDevices(devices)
        setSetStateScenes(scenes)
        setSetStateBridgeId(bridgeId)
        setSetStateBridgeHomeResourceId(bridgeHomes[0]?.id ?? null)
        const families = await reconcileSceneFamilies(scenes.map((s) => ({ id: s.id, name: s.metadata?.name ?? s.id })))
        if (cancelled) return
        setSetStateSceneFamilies(families)
        const bridgeHomeGroupedLightId = bridgeHomes[0]?.services?.find((s) => s.rtype === 'grouped_light')?.rid ?? null

        if (!plugLightId) {
          const firstPlugLightId = devices
            .filter((d) => d.metadata?.archetype === 'plug')
            .map((d) => d.services?.find((s) => s.rtype === 'light')?.rid)
            .find((id): id is string => Boolean(id))
          if (firstPlugLightId) setPlugLightId(firstPlugLightId)
        }

        const action = editingRef.current?.action
        if (action?.type === 'setState') {
          if (action.resourceType === 'light') {
            const lightIds = action.resourceIds && action.resourceIds.length > 0 ? action.resourceIds : [action.resourceId]
            const device = devices.find((d) => d.services?.some((s) => s.rtype === 'light' && s.rid === lightIds[0]))
            if (device && device.metadata?.archetype !== 'plug') {
              setSetStateTargetModeState('lights')
              const lightIdsByRoom: Record<string, string[]> = {}
              for (const lightId of lightIds) {
                const lightDevice = devices.find((d) => d.services?.some((s) => s.rtype === 'light' && s.rid === lightId))
                const ownRoom = lightDevice && rooms.find((r) => r.children?.some((c) => c.rtype === 'device' && c.rid === lightDevice.id))
                if (ownRoom) (lightIdsByRoom[ownRoom.id] ??= []).push(lightId)
              }
              setLightsTarget({ ...EMPTY_LIGHTS_TARGET, lightIdsByRoom })
              setLightsActionMode('color')
              const bodyColor = action.body?.color as { xy?: { x: number; y: number } } | undefined
              const bodyDimming = action.body?.dimming as { brightness?: number } | undefined
              if (bodyColor?.xy) {
                const [r, g, b] = xyToRgb(bodyColor.xy.x, bodyColor.xy.y)
                setLightsActionColor({ r, g, b })
              }
              if (typeof bodyDimming?.brightness === 'number') setLightsActionBrightness(bodyDimming.brightness)
            }
          } else {
            setSetStateTargetModeState('lights')
            setLightsActionMode('scene')
            if (action.resourceType === 'scene') setLightsSceneId(action.resourceId)
            const groupId =
              action.resourceType === 'scene'
                ? scenes.find((s) => s.id === action.resourceId)?.group?.rid
                : undefined
            if (groupId) {
              if (zones.some((z) => z.id === groupId)) setLightsTarget({ ...EMPTY_LIGHTS_TARGET, existingZoneId: groupId })
              else setLightsTarget({ ...EMPTY_LIGHTS_TARGET, roomIds: [groupId] })
            } else if (action.resourceType === 'grouped_light') {
              if (action.resourceId === bridgeHomeGroupedLightId) {
                setLightsTarget({ ...EMPTY_LIGHTS_TARGET, allLamps: true })
              } else {
                const matchingZone = zones.find((z) => z.services?.some((s) => s.rtype === 'grouped_light' && s.rid === action.resourceId))
                const matchingRoom = rooms.find((r) => r.services?.some((s) => s.rtype === 'grouped_light' && s.rid === action.resourceId))
                if (matchingZone) setLightsTarget({ ...EMPTY_LIGHTS_TARGET, existingZoneId: matchingZone.id })
                else if (matchingRoom) setLightsTarget({ ...EMPTY_LIGHTS_TARGET, roomIds: [matchingRoom.id] })
              }
            }
          }
        }
        setSetStateDataLoaded(true)
      } catch (err) {
        if (!cancelled) setSetStateDataError(err instanceof Error ? err.message : 'Failed to load rooms, zones, and lights.')
      } finally {
        if (!cancelled) setSetStateDataLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [actionType, setStateDataLoaded, plugLightId, source])

  const lightsByRoomForSetState = (() => {
    const map: Record<string, { id: string; name: string }[]> = {}
    for (const room of setStateRooms) {
      const list: { id: string; name: string }[] = []
      for (const child of room.children ?? []) {
        if (child.rtype !== 'device') continue
        const childDevice = setStateDevices.find((d) => d.id === child.rid)
        if (childDevice?.metadata?.archetype === 'plug') continue
        const lightService = childDevice?.services?.find((s) => s.rtype === 'light')
        if (!lightService) continue
        const light = setStateLights.find((l) => l.id === lightService.rid)
        list.push({ id: lightService.rid, name: light?.metadata?.name ?? lightService.rid })
      }
      map[room.id] = list
    }
    return map
  })()

  const plugTargets: StateTarget[] = setStateDevices
    .filter((d) => d.metadata?.archetype === 'plug')
    .map((d) => {
      const lightRid = d.services?.find((s) => s.rtype === 'light')?.rid
      if (!lightRid) return null
      const light = setStateLights.find((l) => l.id === lightRid)
      return { id: lightRid, label: light?.metadata?.name ?? d.metadata?.name ?? lightRid }
    })
    .filter((t): t is StateTarget => t !== null)

  const toggleAllLampsTarget = (checked: boolean) => {
    if (checked) setLightsActionMode('scene')
    setLightsTarget((prev) =>
      checked
        ? { ...prev, allLamps: true, existingZoneId: '', roomIds: [], lightIdsByRoom: {} }
        : { ...prev, allLamps: false },
    )
  }

  const selectExistingZoneTarget = (zoneId: string) => {
    if (zoneId) setLightsActionMode('scene')
    setLightsTarget((prev) => ({ ...prev, allLamps: false, existingZoneId: zoneId, roomIds: [], lightIdsByRoom: {} }))
  }

  const toggleRoomTargetLights = (targetRoomId: string, checked: boolean) => {
    if (checked) setLightsActionMode('scene')
    setLightsTarget((prev) => {
      const roomIds = checked ? [...prev.roomIds, targetRoomId] : prev.roomIds.filter((id) => id !== targetRoomId)
      const lightIdsByRoom = { ...prev.lightIdsByRoom }
      delete lightIdsByRoom[targetRoomId]
      return { ...prev, allLamps: false, existingZoneId: '', roomIds, lightIdsByRoom }
    })
  }

  const toggleLightTargetLights = (targetRoomId: string, lightId: string, checked: boolean) => {
    setLightsActionMode('color')
    setLightsTarget((prev) => {
      const current = prev.roomIds.includes(targetRoomId)
        ? (lightsByRoomForSetState[targetRoomId] ?? []).map((light) => light.id)
        : (prev.lightIdsByRoom[targetRoomId] ?? [])
      const nextLights = checked ? [...current, lightId] : current.filter((id) => id !== lightId)
      const roomLightCount = (lightsByRoomForSetState[targetRoomId] ?? []).length
      const roomIds = prev.roomIds.filter((id) => id !== targetRoomId)
      const lightIdsByRoom = { ...prev.lightIdsByRoom }
      if (roomLightCount > 0 && nextLights.length === roomLightCount) {
        delete lightIdsByRoom[targetRoomId]
        roomIds.push(targetRoomId)
      } else {
        lightIdsByRoom[targetRoomId] = nextLights
      }
      return { ...prev, allLamps: false, existingZoneId: '', roomIds, lightIdsByRoom }
    })
  }

  const toggleLightsRoomExpanded = (roomId: string) => {
    setExpandedLightsRoomIds((prev) => {
      const next = new Set(prev)
      if (next.has(roomId)) next.delete(roomId)
      else next.add(roomId)
      return next
    })
  }

  function resolveSceneGroupTarget(state: LightsTargetState): { id: string; rtype: 'room' | 'zone' | 'bridge_home' } | null {
    if (state.allLamps) {
      return setStateBridgeHomeResourceId ? { id: setStateBridgeHomeResourceId, rtype: 'bridge_home' } : null
    }
    if (state.existingZoneId) {
      return { id: state.existingZoneId, rtype: 'zone' }
    }
    if (state.roomIds.length === 1) {
      return { id: state.roomIds[0], rtype: 'room' }
    }
    return null
  }

  const suggestedZoneName = (): string => {
    const highestN = setStateZones.reduce((max, zone) => {
      const match = /^Zone (\d+)$/.exec(zone.metadata?.name ?? '')
      return match ? Math.max(max, Number(match[1])) : max
    }, 0)
    return `Zone ${highestN + 1}`
  }

  const handleCreateZone = async (zoneName: string) => {
    setCreatingZone(true)
    setZoneError(null)
    try {
      const lightIds = new Set<string>()
      for (const targetRoomId of lightsTarget.roomIds) {
        for (const light of lightsByRoomForSetState[targetRoomId] ?? []) lightIds.add(light.id)
      }
      for (const ids of Object.values(lightsTarget.lightIdsByRoom)) {
        for (const id of ids) lightIds.add(id)
      }
      const zoneId = await createBridgeGroup(source, 'zone', { name: zoneName, archetype: 'other', childIds: [...lightIds] })
      const freshZones = await getBridgeGroups(source, 'zone')
      setSetStateZones(freshZones)
      setLightsTarget({ ...EMPTY_LIGHTS_TARGET, existingZoneId: zoneId })
      setZoneCreationOpen(false)
    } catch (err) {
      setZoneError(err instanceof Error ? err.message : 'Failed to create the zone.')
    } finally {
      setCreatingZone(false)
    }
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    void performSubmit()
  }

  const performSubmit = async () => {
    setError(null)

    let trigger: AutomationTrigger
    if (triggerType === 'webhook') {
      if (!webhookSlug.trim()) {
        setError('Webhook slug is required.')
        return
      }
      trigger = { type: 'webhook', slug: webhookSlug.trim(), secret: webhookSecret }
    } else if (triggerType === 'schedule-native') {
      if (scheduleDays.size === 0) {
        setError('Pick at least one day.')
        return
      }
      if (scheduleTimeMode === 'fixed' && !scheduleTime) {
        setError('Pick a time.')
        return
      }
      const includeEndTime = actionType === 'setState' && endTimeEnabled
      if (includeEndTime && endScheduleTimeMode === 'fixed' && !endScheduleTime) {
        setError('Pick an end time.')
        return
      }
      const [hourStr, minuteStr] = scheduleTimeMode === 'fixed' ? scheduleTime.split(':') : ['0', '0']
      const [endHourStr, endMinuteStr] = includeEndTime && endScheduleTimeMode === 'fixed' ? endScheduleTime.split(':') : ['0', '0']
      trigger = {
        type: 'schedule-native',
        recurrenceDays: WEEKDAY_OPTIONS.map((o) => o.day).filter((day) => scheduleDays.has(day)),
        hour: Number(hourStr),
        minute: Number(minuteStr),
        anchor: scheduleTimeMode === 'fixed' ? undefined : scheduleTimeMode,
        anchorOffsetMinutes: scheduleTimeMode === 'fixed' ? undefined : Number(scheduleAnchorOffsetMinutes || 0),
        jitterMinutes: jitterMinutes.trim() ? Number(jitterMinutes) : undefined,
        ...(includeEndTime
          ? {
              endHour: Number(endHourStr),
              endMinute: Number(endMinuteStr),
              endAnchor: endScheduleTimeMode === 'fixed' ? undefined : endScheduleTimeMode,
              endAnchorOffsetMinutes: endScheduleTimeMode === 'fixed' ? undefined : Number(endScheduleAnchorOffsetMinutes || 0),
              endBehavior,
              endFadeMinutes: endBehavior === 'fadeOff' ? Math.max(1, Number(endFadeMinutes || 5)) : undefined,
            }
          : {}),
      }
    } else if (triggerType === 'automation-gate') {
      if (!gateBridgeId || !gateInstanceId) {
        setError('Pick a bridge automation to gate on.')
        return
      }
      trigger = {
        type: 'automation-gate',
        bridgeId: gateBridgeId,
        behaviorInstanceId: gateInstanceId,
        innerTrigger: {
          ...toEventstreamTrigger(gateInnerFields),
          resourceName: resolveResourceName(
            gateInnerFields.resourceType,
            gateInnerFields.resourceId,
            triggerDevices,
            triggerRooms,
            triggerZones,
            triggerScenes,
          ),
        },
      }
    } else {
      trigger = {
        ...toEventstreamTrigger(eventstreamFields),
        resourceName: resolveResourceName(
          eventstreamFields.resourceType,
          eventstreamFields.resourceId,
          triggerDevices,
          triggerRooms,
          triggerZones,
          triggerScenes,
        ),
      }
    }

    let action: AutomationAction
    if (actionType === 'webhook') {
      if (!webhookUrl.trim()) {
        setError('Webhook URL is required.')
        return
      }
      action = { type: 'webhook', url: webhookUrl.trim() }
    } else if (selectedActionModule) {
      const missing = selectedActionModule.configSchema.find(
        (field) => field.scope !== 'service' && field.required && !String(moduleConfig[field.key] ?? '').trim(),
      )
      if (missing) {
        setError(`"${missing.label}" is required.`)
        return
      }
      action = { type: 'module', moduleId: selectedActionModule.id, config: moduleConfig }
    } else if (setStateTargetMode === 'plugs') {
      if (!plugLightId) {
        setError('Pick a smart plug.')
        return
      }
      action = {
        type: 'setState',
        resourceType: 'light',
        resourceId: plugLightId,
        resourceName: resolveResourceName('light', plugLightId, setStateDevices, setStateRooms, setStateZones, []),
        body: plugPowerStateToBody(plugPowerState),
        bridgeId: setStateBridgeId,
      }
    } else {
      const individualLightIds = individualLightsSingleRoomIds(lightsTarget)
      const offerBothModes = lightsTargetOffersSceneMode(lightsTarget)
      const useColorMode = individualLightIds ? offerBothModes ? lightsActionMode === 'color' : true : offerBothModes && lightsActionMode === 'color'

      if (useColorMode) {
        const lightIds = individualLightIds ?? resolveLightsTargetLightIds(lightsTarget, setStateRooms, setStateZones, setStateDevices)
        if (lightIds.length === 0) {
          setError('Pick at least one room, zone, or light before picking a color.')
          return
        }
        const [x, y] = rgbToXy(lightsActionColor.r, lightsActionColor.g, lightsActionColor.b)
        const resourceName = describeLightsTargetLabel(lightsTarget, setStateRooms, setStateZones, lightIds, setStateLights)
        action = {
          type: 'setState',
          resourceType: 'light',
          resourceId: lightIds[0],
          resourceIds: lightIds,
          resourceName,
          body: { on: { on: true }, color: { xy: { x, y } }, dimming: { brightness: lightsActionBrightness } },
          bridgeId: setStateBridgeId,
        }
      } else {
        if (needsZoneForLightsTarget(lightsTarget)) {
          const matchingZoneId = findMatchingExistingZone(lightsTarget, setStateRooms, setStateZones, setStateDevices)
          if (matchingZoneId) {
            setLightsTarget({ ...EMPTY_LIGHTS_TARGET, existingZoneId: matchingZoneId })
            return
          }
          setZoneCreationOpen(true)
          return
        }
        const sceneTarget = resolveSceneGroupTarget(lightsTarget)
        if (!sceneTarget) {
          setError('Pick at least one room, zone, or "All lamps" before picking a scene.')
          return
        }
        if (!lightsSceneId) {
          setError('Pick a scene.')
          return
        }
        action = {
          type: 'setState',
          resourceType: 'scene',
          resourceId: lightsSceneId,
          resourceName: resolveResourceName('scene', lightsSceneId, setStateDevices, setStateRooms, setStateZones, setStateScenes),
          body: { recall: { action: 'active' } },
          bridgeId: setStateBridgeId,
        }
      }
    }

    setSubmitting(true)
    try {
      await onSubmit({ name: name.trim(), trigger, action })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to ${editing ? 'save' : 'create'} automation.`)
    } finally {
      setSubmitting(false)
    }
  }

  const triggerValid =
    triggerType === 'webhook'
      ? webhookSlug.trim().length > 0
      : triggerType === 'schedule-native'
        ? scheduleDays.size > 0 &&
          (scheduleTimeMode !== 'fixed' || scheduleTime.length > 0) &&
          (!(actionType === 'setState' && endTimeEnabled) || endScheduleTimeMode !== 'fixed' || endScheduleTime.length > 0)
        : triggerType === 'automation-gate'
          ? Boolean(gateBridgeId && gateInstanceId && gateInnerFields.field.trim() && gateInnerFields.value.trim())
          : eventstreamFields.field.trim().length > 0 && eventstreamFields.value.trim().length > 0

  const actionValid =
    actionType === 'webhook'
      ? webhookUrl.trim().length > 0
      : selectedActionModule
        ? !selectedActionModule.configSchema.some(
            (field) => field.scope !== 'service' && field.required && !String(moduleConfig[field.key] ?? '').trim(),
          )
        : setStateTargetMode === 'plugs'
          ? Boolean(plugLightId)
          : (() => {
              const individualLightIds = individualLightsSingleRoomIds(lightsTarget)
              const offerBothModes = lightsTargetOffersSceneMode(lightsTarget)
              const useColorMode = individualLightIds ? offerBothModes ? lightsActionMode === 'color' : true : offerBothModes && lightsActionMode === 'color'
              if (useColorMode) {
                return (individualLightIds ?? resolveLightsTargetLightIds(lightsTarget, setStateRooms, setStateZones, setStateDevices)).length > 0
              }
              return needsZoneForLightsTarget(lightsTarget) || (resolveSceneGroupTarget(lightsTarget) !== null && Boolean(lightsSceneId))
            })()

  const individualLightIds = individualLightsSingleRoomIds(lightsTarget)
  const lightsOfferBothModes = lightsTargetOffersSceneMode(lightsTarget)
  const lightsUseColorMode = individualLightIds ? lightsOfferBothModes ? lightsActionMode === 'color' : true : lightsOfferBothModes && lightsActionMode === 'color'
  const hasAnyLightsSelection = lightsOfferBothModes || Boolean(individualLightIds?.length)

  return (
    <div className="automation-form">
      <form onSubmit={handleSubmit} autoComplete="off">
        <datalist id={RESOURCE_TYPE_DATALIST_ID}>
          {knownResourceTypes.map((type) => (
            <option key={type} value={type} />
          ))}
        </datalist>

        <fieldset className="field">
          <label className="field">
            <span>Name</span>
            <input
              type="text"
              name="add-automation-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Garden motion at night"
              required
            />
          </label>
        </fieldset>

        <div className="tile-button-row">
          <button
            type="button"
            className={`tile-button${activeStep === 'condition' ? ' active' : ''}`}
            onClick={() => setActiveStep('condition')}
          >
            Condition
          </button>
          <button
            type="button"
            className={`tile-button${activeStep === 'action' ? ' active' : ''}`}
            onClick={() => setActiveStep('action')}
          >
            Action
          </button>
        </div>

        <div className="automation-form-steps">
        <fieldset className="field" hidden={activeStep !== 'condition'}>
          <legend>When…</legend>
          <label className="field">
            <span>Trigger</span>
            <select
              name="add-automation-trigger-type"
              value={triggerType}
              onChange={(e) => setTriggerType(e.target.value as AutomationTrigger['type'])}
            >
              <option value="eventstream">EventStream</option>
              <option value="webhook">Webhook</option>
              <option value="schedule-native">Schedule</option>
              <option value="automation-gate">EventStream, gated by a bridge Automation</option>
            </select>
          </label>

          {triggerType === 'eventstream' && (
            <EventstreamFields
              idPrefix="add-automation"
              fields={eventstreamFields}
              onChange={setEventstreamFields}
              resourceCandidates={resourceIdCandidates(eventstreamFields.resourceType, triggerDevices, triggerRooms, triggerZones, triggerScenes)}
            />
          )}

          {triggerType === 'webhook' && (
            <>
              <label className="field">
                <span>Endpoint slug</span>
                <input
                  type="text"
                  name="add-automation-webhook-slug"
                  value={webhookSlug}
                  onChange={(e) => setWebhookSlug(e.target.value)}
                  placeholder="rat-cam-motion"
                  required
                />
              </label>
              {webhookSlug.trim() && (
                <div className="field-hint automation-webhook-example">
                  <code>{buildWebhookTriggerUrl(webhookSlug.trim())}</code>
                  <CopyButton label="Copy as curl" getText={() => webhookCurlExample({ type: 'webhook', slug: webhookSlug.trim(), secret: webhookSecret })} />
                </div>
              )}
            </>
          )}

          {triggerType === 'schedule-native' && (
            <>
              <label className="field">
                <span>Days</span>
                <div className="weekday-picker" role="group" aria-label="Days of the week" data-help-key="add-automation-schedule-days">
                  {WEEKDAY_OPTIONS.map((day) => (
                    <button
                      key={day.day}
                      type="button"
                      className="weekday-picker-day"
                      aria-pressed={scheduleDays.has(day.day)}
                      onClick={() =>
                        setScheduleDays((prev) => {
                          const next = new Set(prev)
                          if (next.has(day.day)) next.delete(day.day)
                          else next.add(day.day)
                          return next
                        })
                      }
                    >
                      {day.label}
                    </button>
                  ))}
                </div>
              </label>
              <label className="field">
                <span>Trigger time</span>
                <select
                  name="add-automation-schedule-time-mode"
                  value={scheduleTimeMode}
                  onChange={(e) => setScheduleTimeMode(e.target.value as typeof scheduleTimeMode)}
                >
                  <option value="fixed">At a fixed time</option>
                  <option value="sunrise">Sunrise</option>
                  <option value="sunset">Sunset</option>
                </select>
              </label>
              {scheduleTimeMode === 'fixed' ? (
                <label className="field">
                  <span>Time</span>
                  <button type="button" className="link-button" onClick={() => setScheduleTimePickerOpen(true)}>
                    {scheduleTime
                      ? formatTime(Number(scheduleTime.split(':')[0]), Number(scheduleTime.split(':')[1]), timeFormat)
                      : 'Pick a time'}
                  </button>
                </label>
              ) : (
                <>
                  <label className="field">
                    <span>Offset, minutes (optional)</span>
                    <input
                      type="number"
                      name="add-automation-schedule-anchor-offset"
                      value={scheduleAnchorOffsetMinutes}
                      onChange={(e) => setScheduleAnchorOffsetMinutes(e.target.value)}
                      placeholder="-30 fires 30min before"
                    />
                  </label>
                  <p className="field-hint">
                    Fires relative to today's real {scheduleTimeMode}, computed from the home location set on the Settings
                    tab -- not a fixed clock time, so it shifts with the seasons the same way {scheduleTimeMode} itself does.
                  </p>
                </>
              )}
              <label className="field">
                <span>Jitter, ± minutes (optional)</span>
                <input
                  type="number"
                  name="add-automation-jitter"
                  value={jitterMinutes}
                  onChange={(e) => setJitterMinutes(e.target.value)}
                  min={0}
                  placeholder="15"
                />
              </label>
              {actionType === 'setState' && (
                <>
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      name="add-automation-schedule-end-enabled"
                      checked={endTimeEnabled}
                      onChange={(e) => setEndTimeEnabled(e.target.checked)}
                    />
                    Also act at an end time
                  </label>
                  {endTimeEnabled && (
                    <>
                      <label className="field">
                        <span>End time</span>
                        <select
                          name="add-automation-schedule-end-time-mode"
                          value={endScheduleTimeMode}
                          onChange={(e) => setEndScheduleTimeMode(e.target.value as typeof endScheduleTimeMode)}
                        >
                          <option value="fixed">At a fixed time</option>
                          <option value="sunrise">Sunrise</option>
                          <option value="sunset">Sunset</option>
                        </select>
                      </label>
                      {endScheduleTimeMode === 'fixed' ? (
                        <label className="field">
                          <span>Time</span>
                          <button type="button" className="link-button" onClick={() => setEndScheduleTimePickerOpen(true)}>
                            {endScheduleTime
                              ? formatTime(Number(endScheduleTime.split(':')[0]), Number(endScheduleTime.split(':')[1]), timeFormat)
                              : 'Pick a time'}
                          </button>
                        </label>
                      ) : (
                        <label className="field">
                          <span>Offset, minutes (optional)</span>
                          <input
                            type="number"
                            name="add-automation-schedule-end-anchor-offset"
                            value={endScheduleAnchorOffsetMinutes}
                            onChange={(e) => setEndScheduleAnchorOffsetMinutes(e.target.value)}
                            placeholder="-30 fires 30min before"
                          />
                        </label>
                      )}
                      <label className="field">
                        <span>End behavior</span>
                        <select
                          name="add-automation-schedule-end-behavior"
                          value={endBehavior}
                          onChange={(e) => setEndBehavior(e.target.value as typeof endBehavior)}
                        >
                          <option value="revert">Revert to previous state</option>
                          <option value="fadeOff">Fade to off</option>
                        </select>
                      </label>
                      {endBehavior === 'fadeOff' ? (
                        <>
                          <label className="field">
                            <span>Fade duration, minutes</span>
                            <input
                              type="number"
                              name="add-automation-schedule-end-fade-minutes"
                              value={endFadeMinutes}
                              onChange={(e) => setEndFadeMinutes(e.target.value)}
                              min={1}
                            />
                          </label>
                          <p className="field-hint">
                            Fades every light this touched down to off over the given duration, the same way a
                            bridge-native schedule automation ends.
                          </p>
                        </>
                      ) : (
                        <p className="field-hint">
                          Reverts every light this touched back to whatever it was doing right before the start
                          action fired -- not a second configured action, there's nothing else to set up here.
                          HeyHue-only, never saved to the bridge itself.
                        </p>
                      )}
                    </>
                  )}
                </>
              )}
            </>
          )}

          {triggerType === 'automation-gate' && (
            <>
              {gateLoading && <p className="entry-notice entry-notice-neutral">Loading bridge automations…</p>}
              {gateLoadError && <p role="alert">{gateLoadError}</p>}
              {!gateLoading && !gateLoadError && (
                <label className="field">
                  <span>Gate on</span>
                  <select name="add-automation-gate-instance" value={gateInstanceId} onChange={(e) => setGateInstanceId(e.target.value)} required>
                    {gateInstances.length === 0 && <option value="">No automations found on this bridge</option>}
                    {gateInstances.map((instance) => (
                      <option key={instance.id} value={instance.id}>
                        {behaviorInstanceLabel(instance, scriptNames)}
                        {!instance.enabled ? ' (disabled on bridge)' : ''}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <p className="field-hint">
                Only fires if this bridge Automation is both enabled and currently within its own active window --
                supported today for the "Natural wake-up" template specifically.
              </p>
              <p className="field-hint">...and this Hue EventStream event also matches:</p>
              <EventstreamFields
                idPrefix="add-automation-gate-inner"
                fields={gateInnerFields}
                onChange={setGateInnerFields}
                resourceCandidates={resourceIdCandidates(gateInnerFields.resourceType, triggerDevices, triggerRooms, triggerZones, triggerScenes)}
              />
            </>
          )}
        </fieldset>

        <fieldset className="field" hidden={activeStep !== 'action'}>
          <legend>Then…</legend>
          <label className="field">
            <span>Action</span>
            <select name="add-automation-action-type" value={actionType} onChange={(e) => setActionType(e.target.value)}>
              <option value="webhook">Webhook</option>
              <option value="setState">Hue</option>
              {visibleActionModules.map((module) => (
                <option key={module.id} value={module.id}>
                  {module.label}
                </option>
              ))}
            </select>
          </label>

          {actionType === 'webhook' && (
            <label className="field">
              <span>Webhook URL</span>
              <input
                type="text"
                name="add-automation-webhook-url"
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder="https://events.pagerduty.com/..."
                required
              />
            </label>
          )}

          {actionType === 'setState' && (
            <>
              <label className="field">
                <span>Target type</span>
                <select
                  name="add-automation-state-target-mode"
                  value={setStateTargetMode}
                  onChange={(e) => setSetStateTargetModeState(e.target.value as SetStateTargetMode)}
                >
                  {(Object.keys(SET_STATE_TARGET_MODE_LABELS) as SetStateTargetMode[]).map((mode) => (
                    <option key={mode} value={mode}>
                      {SET_STATE_TARGET_MODE_LABELS[mode]}
                    </option>
                  ))}
                </select>
              </label>

              {setStateDataLoading && <p className="entry-notice entry-notice-neutral">Loading rooms, zones, and lights…</p>}
              {setStateDataError && <p role="alert">{setStateDataError}</p>}

              {!setStateDataLoading && !setStateDataError && setStateTargetMode === 'lights' && (
                <div className="field">
                  <label className="checkbox-row">
                    <input type="checkbox" checked={lightsTarget.allLamps} onChange={(e) => toggleAllLampsTarget(e.target.checked)} />
                    All lamps
                  </label>

                  {setStateRooms.map((room) => {
                    const expanded = expandedLightsRoomIds.has(room.id)
                    const roomLights = lightsByRoomForSetState[room.id] ?? []
                    const selectedLightIds = lightsTarget.lightIdsByRoom[room.id] ?? []
                    const allLightsIndividuallyChecked = roomLights.length > 0 && selectedLightIds.length === roomLights.length
                    const roomChecked = lightsTarget.roomIds.includes(room.id) || allLightsIndividuallyChecked
                    const roomPartiallyPicked = !roomChecked && selectedLightIds.length > 0
                    return (
                      <div key={room.id} className="switch-target-room">
                        <div className="switch-target-room-header">
                          <button
                            type="button"
                            className="switch-target-room-chevron"
                            aria-expanded={expanded}
                            aria-label={expanded ? `Collapse ${room.metadata?.name ?? room.id}` : `Expand ${room.metadata?.name ?? room.id}`}
                            onClick={() => toggleLightsRoomExpanded(room.id)}
                            disabled={roomLights.length === 0}
                          >
                            {expanded ? '▾' : '▸'}
                          </button>
                          <label className="checkbox-row" title={roomLights.length === 0 ? 'Has no lights' : undefined}>
                            <input
                              type="checkbox"
                              checked={roomChecked}
                              disabled={roomLights.length === 0}
                              ref={(el) => {
                                if (el) el.indeterminate = roomPartiallyPicked
                              }}
                              onChange={(e) => toggleRoomTargetLights(room.id, e.target.checked)}
                            />
                            {room.metadata?.name ?? room.id}
                          </label>
                        </div>
                        {expanded && (
                          <div className="switch-target-room-lights">
                            {roomLights.map((light) => (
                              <label key={light.id} className="checkbox-row">
                                <input
                                  type="checkbox"
                                  checked={roomChecked || selectedLightIds.includes(light.id)}
                                  onChange={(e) => toggleLightTargetLights(room.id, light.id, e.target.checked)}
                                />
                                {light.name}
                              </label>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}

                  {setStateZones.length > 0 && <p className="switch-target-section-label">Zones</p>}
                  {setStateZones.map((zone) => (
                    <label key={zone.id} className="checkbox-row">
                      <input
                        type="checkbox"
                        checked={lightsTarget.existingZoneId === zone.id}
                        onChange={(e) => selectExistingZoneTarget(e.target.checked ? zone.id : '')}
                      />
                      {zone.metadata?.name ?? zone.id}
                    </label>
                  ))}

                  {needsZoneForLightsTarget(lightsTarget) && (
                    <p className="field-hint switch-zone-hint">
                      More than one target needs a zone first -- Save will ask you to name one, then you can pick a
                      scene for it below.
                    </p>
                  )}
                </div>
              )}

              {!setStateDataLoading && !setStateDataError && setStateTargetMode === 'plugs' && (
                <>
                  <label className="field">
                    <span>Which plug</span>
                    <select name="add-automation-state-plug-id" value={plugLightId} onChange={(e) => setPlugLightId(e.target.value)} required>
                      {plugTargets.length === 0 && <option value="">None found</option>}
                      {plugTargets.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="field">
                    <span>Power</span>
                    <select
                      name="add-automation-state-power"
                      value={plugPowerState.power}
                      onChange={(e) => setPlugPowerState({ power: e.target.value as 'on' | 'off' })}
                    >
                      <option value="on">On</option>
                      <option value="off">Off</option>
                    </select>
                  </label>
                </>
              )}
            </>
          )}

          {selectedActionModule && (
            <>
              {actionModulesLoading && <p className="entry-notice entry-notice-neutral">Loading action modules…</p>}
              {actionModulesError && <p role="alert">{actionModulesError}</p>}
              {!actionModulesLoading && !actionModulesError && (
                <ActionModuleFields
                  module={selectedActionModule}
                  config={moduleConfig}
                  onChange={setModuleConfig}
                  needsServiceSetup={selectedModuleNeedsServiceSetup}
                  onConfigureService={() => {
                    onRequestServiceSettings()
                    onClose()
                  }}
                />
              )}
            </>
          )}
        </fieldset>

        {setStateTargetMode === 'lights' && hasAnyLightsSelection && (
          <fieldset className="field" hidden={activeStep !== 'action'}>
            <legend>Settings</legend>
            <div className="field">
              <div className="color-mode-tabs">
                <button
                  type="button"
                  className={lightsUseColorMode ? 'active' : undefined}
                  onClick={() => setLightsActionMode('color')}
                >
                  Color &amp; brightness
                </button>
                <button
                  type="button"
                  className={!lightsUseColorMode ? 'active' : undefined}
                  disabled={!lightsOfferBothModes}
                  title={lightsOfferBothModes ? undefined : 'Pick a whole room, zone, or All lamps to use a scene'}
                  onClick={() => setLightsActionMode('scene')}
                >
                  Scene
                </button>
              </div>
              {lightsUseColorMode ? (
                <>
                  <ColorModePicker color={lightsActionColor} onChange={setLightsActionColor} />
                  <label className="field">
                    <span>Brightness ({lightsActionBrightness}%)</span>
                    <input
                      type="range"
                      name="add-automation-state-lights-brightness"
                      min={1}
                      max={100}
                      value={lightsActionBrightness}
                      onChange={(e) => setLightsActionBrightness(Number(e.target.value))}
                    />
                  </label>
                </>
              ) : (
                resolveSceneGroupTarget(lightsTarget) && (
                  <label className="field">
                    <span>Scene</span>
                    <ScenePicker
                      source={source}
                      families={setStateSceneFamilies}
                      scenes={setStateScenes}
                      target={resolveSceneGroupTarget(lightsTarget)!}
                      rooms={setStateRooms}
                      zones={setStateZones}
                      devices={setStateDevices}
                      lights={setStateLights}
                      value={lightsSceneId}
                      name="add-automation-state-scene"
                      onFamiliesChange={setSetStateSceneFamilies}
                      onChange={setLightsSceneId}
                    />
                  </label>
                )
              )}
            </div>
          </fieldset>
        )}
        </div>

        {error && (
          <p role="alert" className="field">
            {error}
          </p>
        )}

        <div className="dialog-actions">
          {editing && onRequestDelete && (
            <button type="button" className="button-danger" onClick={onRequestDelete} disabled={submitting}>
              Delete
            </button>
          )}
          <button type="submit" disabled={submitting || !name.trim() || !triggerValid || !actionValid}>
            {editing ? (submitting ? 'Saving…' : 'Save') : submitting ? 'Creating…' : 'Create automation'}
          </button>
        </div>
      </form>

      <CreateZoneDialog
        open={zoneCreationOpen}
        defaultName={zoneCreationOpen ? suggestedZoneName() : ''}
        creating={creatingZone}
        error={zoneError}
        onCreate={(zoneName) => void handleCreateZone(zoneName)}
        onClose={() => setZoneCreationOpen(false)}
      />

      <TimeSlotPicker
        open={scheduleTimePickerOpen}
        initialHour={scheduleTime ? Number(scheduleTime.split(':')[0]) : 0}
        initialMinute={scheduleTime ? Number(scheduleTime.split(':')[1]) : 0}
        timeFormat={timeFormat}
        onConfirm={(hour, minute) => setScheduleTime(formatTime(hour, minute, '24h'))}
        onClose={() => setScheduleTimePickerOpen(false)}
      />

      <TimeSlotPicker
        open={endScheduleTimePickerOpen}
        initialHour={endScheduleTime ? Number(endScheduleTime.split(':')[0]) : 0}
        initialMinute={endScheduleTime ? Number(endScheduleTime.split(':')[1]) : 0}
        timeFormat={timeFormat}
        onConfirm={(hour, minute) => setEndScheduleTime(formatTime(hour, minute, '24h'))}
        onClose={() => setEndScheduleTimePickerOpen(false)}
      />
    </div>
  )
}
