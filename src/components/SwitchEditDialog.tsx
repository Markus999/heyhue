import { useEffect, useMemo, useRef, useState, type Dispatch, type KeyboardEvent, type MouseEvent, type SetStateAction } from 'react'
import {
  createBridgeBehaviorInstance,
  createBridgeGroup,
  getBridgeBehaviorInstances,
  getBridgeGroups,
  getBridgeHomeId,
  getBridgeLights,
  getBridgeScenes,
  getDevices,
  getV2Resource,
  moveDeviceToRoom,
  renameDevice,
  type BridgeBehaviorInstance,
  type BridgeGroup,
  type BridgeLightRef,
  type BridgeScene,
  type BridgeSource,
  type Device,
} from '../lib/bridgeSource'
import { getSettings } from '../api/hueSettings'
import { reconcileSceneFamilies, type SceneFamily } from '../api/hueSceneFamilies'
import { humanizeBridgeError } from '../lib/bridgeErrors'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'
import { rawToSceneIds, sceneIdsToRaw, type SceneCycleExtendedRaw } from '../lib/switchSceneCycle'
import { rawToSlots, seedDefaultSlots, slotsToRaw, type TimeBasedExtendedRaw, type TimeSlotDraft } from '../lib/switchTimeBased'
import { builtInSwitchTemplateFor, TAP_DIAL_SCRIPT_ID } from '../lib/switchTapDialTemplate'
import {
  CreateZoneDialog,
  OnDimOffDialog,
  OnDimOnDialog,
  type SceneTarget,
  onDimOffOptionName,
  PressActionDialog,
  pressOptionName,
} from './SwitchButtonDialogs'

interface SwitchEditDialogProps {
  open: boolean
  source: BridgeSource
  deviceId: string
  deviceName: string
  onSaved?: () => void
  onClose: () => void
}

interface TapDialWhere {
  group?: { rid: string; rtype: string }
}

interface TapDialButtonConfig {
  on_short_release?: {
    recall_single_extended?: {
      actions?: { action?: { recall?: { rid: string; rtype: string } } }[]
      with_off?: { enabled?: boolean }
    }
    scene_cycle_extended?: SceneCycleExtendedRaw
    time_based_extended?: TimeBasedExtendedRaw
    action?: string
  }
  on_long_press?: {
    action?: string
    time_based_extended?: TimeBasedExtendedRaw
    recall_single_extended?: {
      actions?: { action?: { recall?: { rid: string; rtype: string } } }[]
      with_off?: { enabled?: boolean }
    }
  }
  where?: TapDialWhere[]
  [key: string]: unknown
}

interface TapDialRotaryConfig {
  where?: TapDialWhere[]
  on_dim_off?: { action?: string }
  on_dim_on?: { recall_single?: { action?: string | { recall?: { rid: string; rtype: string } } }[] }
}

interface TapDialConfiguration {
  device?: { rid: string; rtype: string }
  model_id?: string
  buttons?: Record<string, TapDialButtonConfig>
  rotaries?: Record<string, TapDialRotaryConfig>
  [key: string]: unknown
}

interface ButtonTargetState {
  actionType: 'lamps' | 'automation' | null
  allLamps: boolean
  existingZoneId: string | null
  roomIds: string[]
  lightIdsByRoom: Record<string, string[]>
  resolvedZoneId: string | null
}

function hasPartialLights(state: ButtonTargetState): boolean {
  return Object.values(state.lightIdsByRoom).some((ids) => ids.length > 0)
}

const MAX_DIRECT_ROOMS = 3

function isDirectRoomList(state: ButtonTargetState): boolean {
  return (
    !state.allLamps &&
    !state.existingZoneId &&
    state.roomIds.length > 0 &&
    state.roomIds.length <= MAX_DIRECT_ROOMS &&
    !hasPartialLights(state)
  )
}

function needsZone(state: ButtonTargetState): boolean {
  if (state.allLamps || state.existingZoneId) return false
  if (hasPartialLights(state)) return true
  return state.roomIds.length > MAX_DIRECT_ROOMS
}

function buildWhereFromState(state: ButtonTargetState, bridgeHomeId: string | null): TapDialWhere[] | undefined {
  if (state.allLamps) {
    return bridgeHomeId ? [{ group: { rid: bridgeHomeId, rtype: 'bridge_home' } }] : undefined
  }
  if (state.existingZoneId) return [{ group: { rid: state.existingZoneId, rtype: 'zone' } }]
  if (isDirectRoomList(state)) {
    return state.roomIds.map((targetRoomId) => ({ group: { rid: targetRoomId, rtype: 'room' } }))
  }
  if (needsZone(state) && state.resolvedZoneId) return [{ group: { rid: state.resolvedZoneId, rtype: 'zone' } }]
  return undefined
}

const BUTTON_ORDINALS = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth']

const SWITCH_MODEL_NAMES: Record<string, string> = {
  RDM002: 'Hue Tap Dial Switch',
  RWL020: 'Hue Dimmer Switch (gen 1)',
  RWL021: 'Hue Dimmer Switch (gen 1)',
  RWL022: 'Hue Dimmer Switch (gen 2)',
  ROM001: 'Hue Smart Button',
  RDM003: 'Hue Smart Button',
  RDM005: 'Hue Smart Button',
}

function switchModelLabel(modelId: string | undefined): string {
  if (!modelId) return 'switch'
  return SWITCH_MODEL_NAMES[modelId] ?? modelId
}

const LONG_PRESS_LABELS: Record<string, string> = {
  all_off: "Turns off the selected room's lights",
  dim_alternate: 'Brightens, then dims on a second hold within 3s',
  do_nothing: "Won't do anything",
  home_off: 'Turns off every light in the home',
  dim_up: "Brightens the selected room's lights",
  dim_down: "Dims the selected room's lights",
}

const SHORT_PRESS_LABELS: Record<string, string> = {
  do_nothing: "Won't do anything",
  all_off: "Turns off the selected room's lights",
  home_off: 'Turns off every light in the home',
  dim_up: "Brightens the selected room's lights",
  dim_down: "Dims the selected room's lights",
}

const FLAT_ACTION_TO_OPTION_ID: Record<string, string> = {
  do_nothing: 'do_nothing',
  all_off: 'lights_off',
  home_off: 'home_off',
  dim_up: 'brighten',
  dim_down: 'dim',
}

function seedButtonState(buttonConfig: { where?: TapDialWhere[] } | undefined): ButtonTargetState {
  const whereEntries = buttonConfig?.where ?? []
  const allLamps = whereEntries.some((w) => w.group?.rtype === 'bridge_home')
  const existingZoneId = whereEntries.find((w) => w.group?.rtype === 'zone')?.group?.rid ?? null
  const roomIds = whereEntries.filter((w) => w.group?.rtype === 'room').map((w) => w.group!.rid)
  const hasExistingShape = whereEntries.length > 0
  if (!allLamps && !existingZoneId && roomIds.length === 0 && !hasExistingShape) {
    return { actionType: null, allLamps: false, existingZoneId: null, roomIds: [], lightIdsByRoom: {}, resolvedZoneId: null }
  }
  return { actionType: 'lamps', allLamps, existingZoneId, roomIds, lightIdsByRoom: {}, resolvedZoneId: null }
}


function describeRecallActions(
  actions: { action?: { recall?: { rid: string; rtype: string } } }[] | undefined,
  scenes: BridgeScene[],
): string | null {
  if (!actions || actions.length === 0) return null
  const names: string[] = []
  for (const a of actions) {
    if (a.action?.recall?.rtype !== 'scene') return null
    names.push(scenes.find((s) => s.id === a.action?.recall?.rid)?.metadata?.name ?? a.action.recall.rid)
  }
  const unique = Array.from(new Set(names))
  return unique.length === 1 ? `recalls scene "${unique[0]}"` : `recalls ${names.length} scenes (${unique.join(', ')})`
}

function shortPressSummary(buttonConfig: TapDialButtonConfig | undefined, scenes: BridgeScene[]): string {
  const sr = buttonConfig?.on_short_release
  const recallDesc = describeRecallActions(sr?.recall_single_extended?.actions, scenes)
  if (recallDesc) return `Currently: ${recallDesc}`
  if (sr?.time_based_extended) return 'Currently: time-based light'
  if (sr?.scene_cycle_extended) return 'Currently: scene cycle'
  if (sr?.action) return `Currently: ${SHORT_PRESS_LABELS[sr.action] ?? sr.action}`
  if (sr) return 'Currently configured in a way not shown here yet.'
  return 'Not configured.'
}

function longPressSummary(buttonConfig: TapDialButtonConfig | undefined, scenes: BridgeScene[]): string {
  const lp = buttonConfig?.on_long_press
  const recallDesc = describeRecallActions(lp?.recall_single_extended?.actions, scenes)
  if (recallDesc) return `Currently: ${recallDesc}`
  if (lp?.time_based_extended) return 'Currently: time-based light'
  if (lp?.action) return `Currently: ${LONG_PRESS_LABELS[lp.action] ?? lp.action}`
  return 'Not configured.'
}

function resolveSelectedOptionId(kind: 'press' | 'pressHold', buttonConfig: TapDialButtonConfig | undefined): string | null {
  if (kind === 'press') {
    const sr = buttonConfig?.on_short_release
    if (sr?.time_based_extended) return 'time_based'
    if (sr?.scene_cycle_extended) return 'scene_cycle'
    if (sr?.recall_single_extended) return 'single_scene'
    if (sr?.action) return FLAT_ACTION_TO_OPTION_ID[sr.action] ?? null
    return null
  }
  const lp = buttonConfig?.on_long_press
  if (lp?.time_based_extended) return 'time_based'
  if (lp?.recall_single_extended) return 'single_scene'
  if (lp?.action === 'dim_alternate') return 'dim_alternate'
  if (lp?.action) return FLAT_ACTION_TO_OPTION_ID[lp.action] ?? null
  return null
}

function currentOptionId(
  rid: string,
  kind: 'press' | 'pressHold',
  buttonConfig: TapDialButtonConfig | undefined,
  pendingTimeBasedByButton: Record<string, TimeSlotDraft[]>,
  pendingLongPressTimeBasedByButton: Record<string, TimeSlotDraft[]>,
  pendingLongPressActionByButton: Record<string, string>,
  pendingSingleSceneByButton: Record<string, (string | null)[]>,
  pendingSceneCycleByButton: Record<string, (string | null)[][]>,
  pendingShortPressActionByButton: Record<string, string>,
  pendingLongPressSingleSceneByButton: Record<string, (string | null)[]>,
): string | null {
  if (kind === 'press') {
    if (pendingTimeBasedByButton[rid]) return 'time_based'
    if (pendingSingleSceneByButton[rid]) return 'single_scene'
    if (pendingSceneCycleByButton[rid]) return 'scene_cycle'
    if (pendingShortPressActionByButton[rid]) return FLAT_ACTION_TO_OPTION_ID[pendingShortPressActionByButton[rid]] ?? null
    return resolveSelectedOptionId('press', buttonConfig)
  }
  if (pendingLongPressTimeBasedByButton[rid]) return 'time_based'
  if (pendingLongPressSingleSceneByButton[rid]) return 'single_scene'
  const pendingAction = pendingLongPressActionByButton[rid]
  if (pendingAction === 'dim_alternate') return 'dim_alternate'
  if (pendingAction) return FLAT_ACTION_TO_OPTION_ID[pendingAction] ?? null
  return resolveSelectedOptionId('pressHold', buttonConfig)
}

function currentSingleSceneIds(
  rid: string,
  buttonConfig: TapDialButtonConfig | undefined,
  pendingSingleSceneByButton: Record<string, (string | null)[]>,
): (string | null)[] {
  if (pendingSingleSceneByButton[rid]) return pendingSingleSceneByButton[rid]
  const actions = buttonConfig?.on_short_release?.recall_single_extended?.actions
  if (!actions || actions.length === 0) return []
  return actions.map((a) => (a.action?.recall?.rtype === 'scene' ? a.action.recall.rid : null))
}

function currentLongPressSingleSceneIds(
  rid: string,
  buttonConfig: TapDialButtonConfig | undefined,
  pendingLongPressSingleSceneByButton: Record<string, (string | null)[]>,
): (string | null)[] {
  if (pendingLongPressSingleSceneByButton[rid]) return pendingLongPressSingleSceneByButton[rid]
  const actions = buttonConfig?.on_long_press?.recall_single_extended?.actions
  if (!actions || actions.length === 0) return []
  return actions.map((a) => (a.action?.recall?.rtype === 'scene' ? a.action.recall.rid : null))
}

function currentSceneCycleIds(
  rid: string,
  buttonConfig: TapDialButtonConfig | undefined,
  pendingSceneCycleByButton: Record<string, (string | null)[][]>,
): (string | null)[][] {
  if (pendingSceneCycleByButton[rid]) return pendingSceneCycleByButton[rid]
  return rawToSceneIds(buttonConfig?.on_short_release?.scene_cycle_extended) ?? []
}

const DIM_OFF_ACTION_TO_OPTION_ID: Record<string, string> = {
  clamp: 'dim_to_min',
  all_off: 'dim_to_off',
}

function currentDimOffOptionId(
  rid: string,
  rotaryConfig: TapDialRotaryConfig | undefined,
  pendingDimOffActionByButton: Record<string, string>,
): string | null {
  const action = pendingDimOffActionByButton[rid] ?? rotaryConfig?.on_dim_off?.action
  return action ? (DIM_OFF_ACTION_TO_OPTION_ID[action] ?? null) : null
}

function currentDimOnSelection(
  rid: string,
  rotaryConfig: TapDialRotaryConfig | undefined,
  pendingDimOnByButton: Record<string, { kind: 'last_on' } | { kind: 'scene'; sceneId: string }>,
): { kind: 'last_on' } | { kind: 'scene'; sceneId: string } | null {
  if (pendingDimOnByButton[rid]) return pendingDimOnByButton[rid]
  const entry = rotaryConfig?.on_dim_on?.recall_single?.[0]?.action
  if (entry === 'last_on') return { kind: 'last_on' }
  if (typeof entry === 'object' && entry?.recall?.rtype === 'scene') return { kind: 'scene', sceneId: entry.recall.rid }
  return null
}

function currentSmartOnOff(
  rid: string,
  kind: 'press' | 'pressHold',
  buttonConfig: TapDialButtonConfig | undefined,
  pendingTimeBasedSmartOnOffByButton: Record<string, boolean>,
  pendingLongPressTimeBasedSmartOnOffByButton: Record<string, boolean>,
  pendingSceneCycleSmartOnOffByButton: Record<string, boolean>,
  pendingSingleSceneSmartOnOffByButton: Record<string, boolean>,
  pendingLongPressSingleSceneSmartOnOffByButton: Record<string, boolean>,
): boolean {
  if (kind === 'press') {
    if (rid in pendingTimeBasedSmartOnOffByButton) return pendingTimeBasedSmartOnOffByButton[rid]
    if (rid in pendingSceneCycleSmartOnOffByButton) return pendingSceneCycleSmartOnOffByButton[rid]
    if (rid in pendingSingleSceneSmartOnOffByButton) return pendingSingleSceneSmartOnOffByButton[rid]
    const sr = buttonConfig?.on_short_release
    return (
      sr?.time_based_extended?.with_off?.enabled ??
      sr?.scene_cycle_extended?.with_off?.enabled ??
      sr?.recall_single_extended?.with_off?.enabled ??
      false
    )
  }
  if (rid in pendingLongPressTimeBasedSmartOnOffByButton) return pendingLongPressTimeBasedSmartOnOffByButton[rid]
  if (rid in pendingLongPressSingleSceneSmartOnOffByButton) return pendingLongPressSingleSceneSmartOnOffByButton[rid]
  const lp = buttonConfig?.on_long_press
  return lp?.time_based_extended?.with_off?.enabled ?? lp?.recall_single_extended?.with_off?.enabled ?? false
}

function clearPendingEntry<T>(setMap: Dispatch<SetStateAction<Record<string, T>>>, rid: string) {
  setMap((prev) => {
    if (!(rid in prev)) return prev
    const next = { ...prev }
    delete next[rid]
    return next
  })
}

function repairArrayLength<T>(arr: T[], length: number): T[] {
  if (arr.length === length) return arr
  if (arr.length > length) return arr.slice(0, length)
  const last = arr[arr.length - 1]
  return [...arr, ...Array.from({ length: length - arr.length }, () => last)]
}

function repairButtonActionLengths(buttonConfig: TapDialButtonConfig): TapDialButtonConfig {
  const whereLength = Math.max(1, buttonConfig.where?.length ?? 1)
  let repaired: TapDialButtonConfig = buttonConfig

  const sr = buttonConfig.on_short_release
  let newSr = sr
  if (sr?.recall_single_extended?.actions) {
    const actions = repairArrayLength(sr.recall_single_extended.actions, whereLength)
    if (actions !== sr.recall_single_extended.actions) {
      newSr = { ...newSr, recall_single_extended: { ...sr.recall_single_extended, actions } }
    }
  }
  if (sr?.scene_cycle_extended?.slots) {
    const slots = sr.scene_cycle_extended.slots.map((step) => repairArrayLength(step, whereLength))
    if (slots.some((step, i) => step !== sr.scene_cycle_extended!.slots[i])) {
      newSr = { ...newSr, scene_cycle_extended: { ...sr.scene_cycle_extended, slots } }
    }
  }
  if (sr?.time_based_extended?.slots) {
    const slots = sr.time_based_extended.slots.map((slot) =>
      slot.actions ? { ...slot, actions: repairArrayLength(slot.actions, whereLength) } : slot,
    )
    if (slots.some((slot, i) => slot.actions !== sr.time_based_extended!.slots[i].actions)) {
      newSr = { ...newSr, time_based_extended: { ...sr.time_based_extended, slots } }
    }
  }
  if (newSr !== sr) repaired = { ...repaired, on_short_release: newSr }

  const lp = buttonConfig.on_long_press
  let newLp = lp
  if (lp?.recall_single_extended?.actions) {
    const actions = repairArrayLength(lp.recall_single_extended.actions, whereLength)
    if (actions !== lp.recall_single_extended.actions) {
      newLp = { ...newLp, recall_single_extended: { ...lp.recall_single_extended, actions } }
    }
  }
  if (lp?.time_based_extended?.slots) {
    const slots = lp.time_based_extended.slots.map((slot) =>
      slot.actions ? { ...slot, actions: repairArrayLength(slot.actions, whereLength) } : slot,
    )
    if (slots.some((slot, i) => slot.actions !== lp.time_based_extended!.slots[i].actions)) {
      newLp = { ...newLp, time_based_extended: { ...lp.time_based_extended, slots } }
    }
  }
  if (newLp !== lp) repaired = { ...repaired, on_long_press: newLp }

  return repaired
}

export function SwitchEditDialog({ open, source, deviceId, deviceName, onSaved, onClose }: SwitchEditDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const [devices, setDevices] = useState<Device[]>([])
  const [rotaryRids, setRotaryRids] = useState<string[]>([])
  const [instance, setInstance] = useState<BridgeBehaviorInstance | null>(null)
  const [allInstances, setAllInstances] = useState<BridgeBehaviorInstance[]>([])
  const [rooms, setRooms] = useState<BridgeGroup[]>([])
  const [zones, setZones] = useState<BridgeGroup[]>([])
  const [lights, setLights] = useState<BridgeLightRef[]>([])
  const [scenes, setScenes] = useState<BridgeScene[]>([])
  const [sceneFamilies, setSceneFamilies] = useState<SceneFamily[]>([])
  const [bridgeHomeId, setBridgeHomeId] = useState<string | null>(null)
  const [timeFormat, setTimeFormat] = useState<'24h' | '12h'>('24h')
  const [creatingInstance, setCreatingInstance] = useState(false)
  const [createInstanceError, setCreateInstanceError] = useState<string | null>(null)

  const [name, setName] = useState('')
  const [initialRoomId, setInitialRoomId] = useState('')
  const [roomId, setRoomId] = useState('')
  const [buttonStates, setButtonStates] = useState<Record<string, ButtonTargetState>>({})
  const [rotaryStates, setRotaryStates] = useState<Record<string, ButtonTargetState>>({})
  const [touchedTargetRids, setTouchedTargetRids] = useState<Set<string>>(new Set())
  const [expandedRoomKeys, setExpandedRoomKeys] = useState<Set<string>>(new Set())

  const [pressTarget, setPressTarget] = useState<{ rid: string; kind: 'press' | 'pressHold' } | null>(null)
  const [rotaryTarget, setRotaryTarget] = useState<{ rid: string; kind: 'dimOff' | 'dimOn' } | null>(null)
  const [pendingDimOffActionByButton, setPendingDimOffActionByButton] = useState<Record<string, string>>({})
  const [pendingDimOnByButton, setPendingDimOnByButton] = useState<
    Record<string, { kind: 'last_on' } | { kind: 'scene'; sceneId: string }>
  >({})
  const [pendingTimeBasedByButton, setPendingTimeBasedByButton] = useState<Record<string, TimeSlotDraft[]>>({})
  const [pendingLongPressTimeBasedByButton, setPendingLongPressTimeBasedByButton] = useState<Record<string, TimeSlotDraft[]>>({})
  const [pendingLongPressActionByButton, setPendingLongPressActionByButton] = useState<Record<string, string>>({})
  const [pendingSingleSceneByButton, setPendingSingleSceneByButton] = useState<Record<string, (string | null)[]>>({})
  const [pendingSceneCycleByButton, setPendingSceneCycleByButton] = useState<Record<string, (string | null)[][]>>({})
  const [pendingShortPressActionByButton, setPendingShortPressActionByButton] = useState<Record<string, string>>({})
  const [pendingLongPressSingleSceneByButton, setPendingLongPressSingleSceneByButton] = useState<Record<string, (string | null)[]>>({})
  const [pendingTimeBasedSmartOnOffByButton, setPendingTimeBasedSmartOnOffByButton] = useState<Record<string, boolean>>({})
  const [pendingLongPressTimeBasedSmartOnOffByButton, setPendingLongPressTimeBasedSmartOnOffByButton] = useState<
    Record<string, boolean>
  >({})
  const [pendingSceneCycleSmartOnOffByButton, setPendingSceneCycleSmartOnOffByButton] = useState<Record<string, boolean>>({})
  const [pendingSingleSceneSmartOnOffByButton, setPendingSingleSceneSmartOnOffByButton] = useState<Record<string, boolean>>(
    {},
  )
  const [pendingLongPressSingleSceneSmartOnOffByButton, setPendingLongPressSingleSceneSmartOnOffByButton] = useState<
    Record<string, boolean>
  >({})
  const [zoneNameTarget, setZoneNameTarget] = useState<string | null>(null)
  const [creatingZone, setCreatingZone] = useState(false)
  const [zoneError, setZoneError] = useState<string | null>(null)
  const [showIncompleteErrors, setShowIncompleteErrors] = useState(false)
  const [activeTileRidState, setActiveTileRidState] = useState<string | null>(null)
  const buttonRowRefs = useRef<Record<string, HTMLButtonElement | null>>({})

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    dialog.addEventListener('close', onClose)
    return () => dialog.removeEventListener('close', onClose)
  }, [onClose])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    // oxlint-disable-next-line react/set-state-in-effect -- fetching fresh switch settings each time this opens is intentional here
    setLoading(true)
    setError(null)
    setSaveError(null)
    void (async () => {
      try {
        const [fetchedDevices, instances, fetchedRooms, fetchedZones, fetchedLights, fetchedScenes, homeId, settings] =
          await Promise.all([
            getDevices(source),
            getBridgeBehaviorInstances(source),
            getBridgeGroups(source, 'room'),
            getBridgeGroups(source, 'zone'),
            getBridgeLights(source),
            getBridgeScenes(source),
            getBridgeHomeId(source),
            getSettings(),
          ])
        if (cancelled) return

        const device = fetchedDevices.find((d) => d.id === deviceId)
        const services = device?.services ?? []
        setDevices(fetchedDevices)
        setRotaryRids(services.filter((s) => s.rtype === 'relative_rotary').map((s) => s.rid))
        setRooms(fetchedRooms)
        setZones(fetchedZones)
        setLights(fetchedLights)
        setScenes(fetchedScenes)
        void reconcileSceneFamilies(fetchedScenes.map((s) => ({ id: s.id, name: s.metadata?.name ?? s.id }))).then(
          (families) => {
            if (!cancelled) setSceneFamilies(families)
          },
        )
        setBridgeHomeId(homeId)
        setTimeFormat(settings.timeFormat)
        setName(device?.metadata?.name ?? deviceName)

        const ownRoom = fetchedRooms.find((room) => room.children?.some((c) => c.rtype === 'device' && c.rid === deviceId))
        setInitialRoomId(ownRoom?.id ?? '')
        setRoomId(ownRoom?.id ?? '')

        setAllInstances(instances)
        const matching = instances.find((i) => (i.configuration as TapDialConfiguration | undefined)?.device?.rid === deviceId)
        setInstance(matching ?? null)

        const config = matching?.configuration as TapDialConfiguration | undefined
        const buttonRids = services.filter((s) => s.rtype === 'button').map((s) => s.rid)
        const seeded: Record<string, ButtonTargetState> = {}
        for (const rid of buttonRids) seeded[rid] = seedButtonState(config?.buttons?.[rid])
        setButtonStates(seeded)
        const seededRotaries: Record<string, ButtonTargetState> = {}
        for (const rid of services.filter((s) => s.rtype === 'relative_rotary').map((s) => s.rid)) {
          seededRotaries[rid] = seedButtonState(config?.rotaries?.[rid])
        }
        setRotaryStates(seededRotaries)
        setTouchedTargetRids(new Set())
        setExpandedRoomKeys(new Set())
        setPendingTimeBasedByButton({})
        setPendingLongPressTimeBasedByButton({})
        setPendingLongPressActionByButton({})
        setPendingSingleSceneByButton({})
        setPendingSceneCycleByButton({})
        setPendingShortPressActionByButton({})
        setPendingLongPressSingleSceneByButton({})
        setPendingDimOffActionByButton({})
        setPendingDimOnByButton({})
        setPendingTimeBasedSmartOnOffByButton({})
        setPendingLongPressTimeBasedSmartOnOffByButton({})
        setPendingSceneCycleSmartOnOffByButton({})
        setPendingSingleSceneSmartOnOffByButton({})
        setPendingLongPressSingleSceneSmartOnOffByButton({})
        setShowIncompleteErrors(false)
        setActiveTileRidState(null)
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load switch settings.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [open, source, deviceId, deviceName])

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) dialog.close()
  }

  const device = devices.find((d) => d.id === deviceId)
  const buttonRids = device?.services?.filter((s) => s.rtype === 'button').map((s) => s.rid) ?? []
  const config = instance?.configuration as TapDialConfiguration | undefined
  const activeTileRid =
    activeTileRidState && [...buttonRids, ...rotaryRids].includes(activeTileRidState)
      ? activeTileRidState
      : (buttonRids[0] ?? rotaryRids[0] ?? null)

  const incompleteButtonRids = new Set<string>()
  for (const rid of buttonRids) {
    const actionType = buttonStates[rid]?.actionType
    if (actionType === null || actionType === undefined) {
      incompleteButtonRids.add(rid)
      continue
    }
    if (actionType !== 'lamps') continue
    const pressId = currentOptionId(
      rid,
      'press',
      config?.buttons?.[rid],
      pendingTimeBasedByButton,
      pendingLongPressTimeBasedByButton,
      pendingLongPressActionByButton,
      pendingSingleSceneByButton,
      pendingSceneCycleByButton,
      pendingShortPressActionByButton,
      pendingLongPressSingleSceneByButton,
    )
    const pressHoldId = currentOptionId(
      rid,
      'pressHold',
      config?.buttons?.[rid],
      pendingTimeBasedByButton,
      pendingLongPressTimeBasedByButton,
      pendingLongPressActionByButton,
      pendingSingleSceneByButton,
      pendingSceneCycleByButton,
      pendingShortPressActionByButton,
      pendingLongPressSingleSceneByButton,
    )
    if (!pressId || !pressHoldId) incompleteButtonRids.add(rid)
  }

  const siblingInstance =
    allInstances.find((i) => {
      const c = i.configuration as TapDialConfiguration | undefined
      return c?.model_id && c.model_id === device?.product_data?.model_id && c.device?.rid !== deviceId
    }) ?? null

  const builtInTemplate = siblingInstance ? null : builtInSwitchTemplateFor(device?.product_data?.model_id)

  const lightsByRoom = useMemo(() => {
    const map: Record<string, { id: string; name: string }[]> = {}
    for (const room of rooms) {
      const list: { id: string; name: string }[] = []
      for (const child of room.children ?? []) {
        if (child.rtype !== 'device') continue
        const childDevice = devices.find((d) => d.id === child.rid)
        const lightService = childDevice?.services?.find((s) => s.rtype === 'light')
        if (!lightService) continue
        const light = lights.find((l) => l.id === lightService.rid)
        list.push({ id: lightService.rid, name: light?.metadata?.name ?? lightService.rid })
      }
      map[room.id] = list
    }
    return map
  }, [rooms, devices, lights])

  const dimmableLightsByRoom = useMemo(() => {
    const map: Record<string, { id: string; name: string }[]> = {}
    for (const [roomId, list] of Object.entries(lightsByRoom)) {
      map[roomId] = list.filter((light) => {
        const owningDevice = devices.find((d) => d.services?.some((s) => s.rtype === 'light' && s.rid === light.id))
        return owningDevice?.metadata?.archetype !== 'plug'
      })
    }
    return map
  }, [lightsByRoom, devices])

  const scopedSceneOptions = (() => {
    const state = pressTarget ? buttonStates[pressTarget.rid] : rotaryTarget ? rotaryStates[rotaryTarget.rid] : undefined
    if (!state) return scenes
    const groupId = state.existingZoneId ?? (state.roomIds.length === 1 && !hasPartialLights(state) ? state.roomIds[0] : null)
    return groupId ? scenes.filter((s) => s.group?.rid === groupId) : scenes
  })()

  const effectiveTargets = (state: ButtonTargetState): SceneTarget[] => {
    if (state.allLamps) return bridgeHomeId ? [{ id: bridgeHomeId, name: 'All lamps', rtype: 'bridge_home' }] : []
    if (state.existingZoneId) {
      const zone = zones.find((z) => z.id === state.existingZoneId)
      return [{ id: state.existingZoneId, name: zone?.metadata?.name ?? state.existingZoneId, rtype: 'zone' }]
    }
    if (isDirectRoomList(state)) {
      return state.roomIds.map((rid) => ({
        id: rid,
        name: rooms.find((r) => r.id === rid)?.metadata?.name ?? rid,
        rtype: 'room',
      }))
    }
    if (needsZone(state) && state.resolvedZoneId) {
      const zone = zones.find((z) => z.id === state.resolvedZoneId)
      return [{ id: state.resolvedZoneId, name: zone?.metadata?.name ?? state.resolvedZoneId, rtype: 'zone' }]
    }
    return []
  }

  const pressTargets = pressTarget && buttonStates[pressTarget.rid] ? effectiveTargets(buttonStates[pressTarget.rid]) : []

  const toggleRoomExpanded = (rid: string, roomIdToToggle: string) => {
    const key = `${rid}:${roomIdToToggle}`
    setExpandedRoomKeys((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const selectActionType = (rid: string, actionType: 'lamps' | 'automation') => {
    setButtonStates((prev) => ({
      ...prev,
      [rid]: {
        actionType,
        allLamps: prev[rid]?.allLamps ?? false,
        existingZoneId: prev[rid]?.existingZoneId ?? null,
        roomIds: prev[rid]?.roomIds ?? [],
        lightIdsByRoom: prev[rid]?.lightIdsByRoom ?? {},
        resolvedZoneId: prev[rid]?.resolvedZoneId ?? null,
      },
    }))
  }

  const toggleAllLamps = (
    setState: Dispatch<SetStateAction<Record<string, ButtonTargetState>>>,
    rid: string,
    checked: boolean,
  ) => {
    setState((prev) => ({
      ...prev,
      [rid]: checked
        ? { ...prev[rid], allLamps: true, existingZoneId: null, roomIds: [], lightIdsByRoom: {}, resolvedZoneId: null }
        : { ...prev[rid], allLamps: false, resolvedZoneId: null },
    }))
    setTouchedTargetRids((prev) => new Set(prev).add(rid))
  }

  const selectExistingZone = (
    setState: Dispatch<SetStateAction<Record<string, ButtonTargetState>>>,
    rid: string,
    zoneId: string,
  ) => {
    setState((prev) => ({
      ...prev,
      [rid]: {
        ...prev[rid],
        allLamps: false,
        existingZoneId: zoneId || null,
        roomIds: [],
        lightIdsByRoom: {},
        resolvedZoneId: null,
      },
    }))
    setTouchedTargetRids((prev) => new Set(prev).add(rid))
  }

  const toggleRoomTarget = (
    setState: Dispatch<SetStateAction<Record<string, ButtonTargetState>>>,
    rid: string,
    targetRoomId: string,
    checked: boolean,
  ) => {
    setState((prev) => {
      const s = prev[rid]
      const roomIds = checked ? [...s.roomIds, targetRoomId] : s.roomIds.filter((id) => id !== targetRoomId)
      const lightIdsByRoom = { ...s.lightIdsByRoom }
      if (checked) delete lightIdsByRoom[targetRoomId]
      return { ...prev, [rid]: { ...s, allLamps: false, existingZoneId: null, roomIds, lightIdsByRoom, resolvedZoneId: null } }
    })
    setTouchedTargetRids((prev) => new Set(prev).add(rid))
  }

  const toggleLightTarget = (
    setState: Dispatch<SetStateAction<Record<string, ButtonTargetState>>>,
    rid: string,
    targetRoomId: string,
    lightId: string,
    checked: boolean,
  ) => {
    setState((prev) => {
      const s = prev[rid]
      const current = s.lightIdsByRoom[targetRoomId] ?? []
      const nextLights = checked ? [...current, lightId] : current.filter((id) => id !== lightId)
      const lightIdsByRoom = { ...s.lightIdsByRoom, [targetRoomId]: nextLights }
      const roomIds = s.roomIds.filter((id) => id !== targetRoomId)
      return { ...prev, [rid]: { ...s, allLamps: false, existingZoneId: null, roomIds, lightIdsByRoom, resolvedZoneId: null } }
    })
    setTouchedTargetRids((prev) => new Set(prev).add(rid))
  }

  const renderTargetPicker = (
    rid: string,
    state: ButtonTargetState,
    setState: Dispatch<SetStateAction<Record<string, ButtonTargetState>>>,
    targetLightsByRoom: Record<string, { id: string; name: string }[]> = lightsByRoom,
  ) => {
    const needsZoneForSave = needsZone(state)
    return (
      <>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={state.allLamps}
            onChange={(e) => toggleAllLamps(setState, rid, e.target.checked)}
          />
          All lamps
        </label>

        {rooms.map((room) => {
          const expanded = expandedRoomKeys.has(`${rid}:${room.id}`)
          const roomLights = targetLightsByRoom[room.id] ?? []
          const selectedLightIds = state.lightIdsByRoom[room.id] ?? []
          const allLightsIndividuallyChecked = roomLights.length > 0 && selectedLightIds.length === roomLights.length
          const roomChecked = state.roomIds.includes(room.id) || allLightsIndividuallyChecked
          const roomPartiallyPicked = !roomChecked && selectedLightIds.length > 0
          return (
            <div key={room.id} className="switch-target-room">
              <div className="switch-target-room-header">
                <button
                  type="button"
                  className="switch-target-room-chevron"
                  aria-expanded={expanded}
                  aria-label={expanded ? `Collapse ${room.metadata?.name ?? room.id}` : `Expand ${room.metadata?.name ?? room.id}`}
                  onClick={() => toggleRoomExpanded(rid, room.id)}
                  disabled={roomLights.length === 0}
                >
                  {expanded ? '▾' : '▸'}
                </button>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={roomChecked}
                    ref={(el) => {
                      if (el) el.indeterminate = roomPartiallyPicked
                    }}
                    onChange={(e) => toggleRoomTarget(setState, rid, room.id, e.target.checked)}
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
                        onChange={(e) => toggleLightTarget(setState, rid, room.id, light.id, e.target.checked)}
                      />
                      {light.name}
                    </label>
                  ))}
                </div>
              )}
            </div>
          )
        })}

        {zones.length > 0 && <p className="switch-target-section-label">Zones</p>}

        {zones.map((zone) => {
          const checked = state.existingZoneId === zone.id
          return (
            <label key={zone.id} className="checkbox-row">
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => selectExistingZone(setState, rid, e.target.checked ? zone.id : '')}
              />
              {zone.metadata?.name ?? zone.id}
            </label>
          )
        })}

        {needsZoneForSave && (
          <p className="field-hint switch-zone-hint">
            {state.resolvedZoneId
              ? 'Will save using the zone just created.'
              : hasPartialLights(state)
                ? 'Picking individual lights needs a zone -- Save will ask you to name a new one for it.'
                : `More than ${MAX_DIRECT_ROOMS} rooms needs a zone (the bridge caps a direct room list at ${MAX_DIRECT_ROOMS}) -- Save will ask you to name a new one for it.`}
          </p>
        )}
      </>
    )
  }

  const suggestedZoneName = (): string => {
    const highestN = zones.reduce((max, zone) => {
      const match = /^Zone (\d+)$/.exec(zone.metadata?.name ?? '')
      return match ? Math.max(max, Number(match[1])) : max
    }, 0)
    return `Zone ${highestN + 1}`
  }

  const handleSave = async () => {
    const pendingZoneRid =
      Object.entries(buttonStates).find(
        ([rid, state]) => touchedTargetRids.has(rid) && needsZone(state) && !state.resolvedZoneId,
      )?.[0] ??
      Object.entries(rotaryStates).find(
        ([rid, state]) => touchedTargetRids.has(rid) && needsZone(state) && !state.resolvedZoneId,
      )?.[0]
    if (pendingZoneRid) {
      setZoneError(null)
      setZoneNameTarget(pendingZoneRid)
      return
    }

    if (incompleteButtonRids.size > 0) {
      setShowIncompleteErrors(true)
      const firstIncompleteRid = buttonRids.find((rid) => incompleteButtonRids.has(rid))
      if (firstIncompleteRid) {
        setActiveTileRidState(firstIncompleteRid)
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            buttonRowRefs.current[firstIncompleteRid]?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          })
        })
      }
      return
    }

    setSaving(true)
    setSaveError(null)
    try {
      const tasks: Promise<unknown>[] = []

      const trimmedName = name.trim()
      if (trimmedName && trimmedName !== device?.metadata?.name) {
        tasks.push(renameDevice(source, deviceId, trimmedName))
      }

      if (roomId && roomId !== initialRoomId) {
        const toRoom = rooms.find((r) => r.id === roomId)
        const fromRoom = rooms.find((r) => r.id === initialRoomId)
        if (toRoom && fromRoom) {
          tasks.push(moveDeviceToRoom(source, deviceId, fromRoom, toRoom))
        } else if (toRoom) {
          tasks.push(
            getV2Resource(source, `room/${toRoom.id}`, {
              method: 'PUT',
              body: { children: [...(toRoom.children ?? []), { rid: deviceId, rtype: 'device' }] },
            }),
          )
        }
      }

      if (instance && config) {
        const updatedButtons = { ...config.buttons }
        for (const [rid, state] of Object.entries(buttonStates)) {
          if (state.actionType !== 'lamps') continue
          if (!touchedTargetRids.has(rid)) continue
          const original = updatedButtons[rid]
          if (!original) continue
          const where = buildWhereFromState(state, bridgeHomeId)
          if (where) updatedButtons[rid] = { ...original, where }
        }
        const updatedRotaries = { ...config.rotaries }
        for (const [rid, state] of Object.entries(rotaryStates)) {
          if (!touchedTargetRids.has(rid)) continue
          const original = updatedRotaries[rid]
          if (!original) continue
          const where = buildWhereFromState(state, bridgeHomeId)
          if (where) updatedRotaries[rid] = { ...original, where }
        }
        for (const [rid, action] of Object.entries(pendingDimOffActionByButton)) {
          const original = updatedRotaries[rid]
          if (!original) continue
          updatedRotaries[rid] = { ...original, on_dim_off: { action } }
        }
        for (const [rid, selection] of Object.entries(pendingDimOnByButton)) {
          const original = updatedRotaries[rid]
          if (!original) continue
          updatedRotaries[rid] = {
            ...original,
            on_dim_on: {
              recall_single: [
                { action: selection.kind === 'last_on' ? 'last_on' : { recall: { rid: selection.sceneId, rtype: 'scene' } } },
              ],
            },
          }
        }
        for (const [rid, slots] of Object.entries(pendingTimeBasedByButton)) {
          const original = updatedButtons[rid]
          if (!original) continue
          updatedButtons[rid] = {
            ...original,
            on_short_release: { time_based_extended: slotsToRaw(slots, pendingTimeBasedSmartOnOffByButton[rid] ?? false) },
          }
        }
        for (const [rid, slots] of Object.entries(pendingLongPressTimeBasedByButton)) {
          const original = updatedButtons[rid]
          if (!original) continue
          updatedButtons[rid] = {
            ...original,
            on_long_press: {
              time_based_extended: slotsToRaw(slots, pendingLongPressTimeBasedSmartOnOffByButton[rid] ?? false),
            },
          }
        }
        for (const [rid, action] of Object.entries(pendingLongPressActionByButton)) {
          const original = updatedButtons[rid]
          if (!original) continue
          updatedButtons[rid] = { ...original, on_long_press: { action } }
        }
        for (const [rid, sceneIds] of Object.entries(pendingLongPressSingleSceneByButton)) {
          const original = updatedButtons[rid]
          if (!original) continue
          updatedButtons[rid] = {
            ...original,
            on_long_press: {
              recall_single_extended: {
                actions: sceneIds.map((sceneId) => ({ action: { recall: { rid: sceneId ?? '', rtype: 'scene' } } })),
                with_off: { enabled: pendingLongPressSingleSceneSmartOnOffByButton[rid] ?? false },
              },
            },
          }
        }
        for (const [rid, sceneIds] of Object.entries(pendingSingleSceneByButton)) {
          const original = updatedButtons[rid]
          if (!original) continue
          updatedButtons[rid] = {
            ...original,
            on_short_release: {
              recall_single_extended: {
                actions: sceneIds.map((sceneId) => ({ action: { recall: { rid: sceneId ?? '', rtype: 'scene' } } })),
                with_off: { enabled: pendingSingleSceneSmartOnOffByButton[rid] ?? false },
              },
            },
          }
        }
        for (const [rid, sceneIds] of Object.entries(pendingSceneCycleByButton)) {
          const original = updatedButtons[rid]
          if (!original) continue
          updatedButtons[rid] = {
            ...original,
            on_short_release: { scene_cycle_extended: sceneIdsToRaw(sceneIds, pendingSceneCycleSmartOnOffByButton[rid] ?? false) },
          }
        }
        for (const [rid, action] of Object.entries(pendingShortPressActionByButton)) {
          const original = updatedButtons[rid]
          if (!original) continue
          updatedButtons[rid] = { ...original, on_short_release: { action } }
        }
        const repairedButtons = Object.fromEntries(
          Object.entries(updatedButtons).map(([rid, buttonConfig]) => [rid, repairButtonActionLengths(buttonConfig)]),
        )
        const updatedConfiguration: TapDialConfiguration = { ...config, buttons: repairedButtons, rotaries: updatedRotaries }
        tasks.push(
          getV2Resource(source, `behavior_instance/${instance.id}`, {
            method: 'PUT',
            body: { configuration: updatedConfiguration },
          }),
        )
      }

      await Promise.all(tasks)
      onSaved?.()
      dialogRef.current?.close()
    } catch (err) {
      setSaveError(err instanceof Error ? humanizeBridgeError(err.message) : 'Failed to save switch settings.')
    } finally {
      setSaving(false)
    }
  }

  const handleCreateZone = async (zoneName: string) => {
    if (!zoneNameTarget) return
    const rid = zoneNameTarget
    const isRotary = rid in rotaryStates
    const state = isRotary ? rotaryStates[rid] : buttonStates[rid]
    setCreatingZone(true)
    setZoneError(null)
    try {
      const lightIds = new Set<string>()
      for (const targetRoomId of state.roomIds) {
        for (const light of lightsByRoom[targetRoomId] ?? []) lightIds.add(light.id)
      }
      for (const ids of Object.values(state.lightIdsByRoom)) {
        for (const id of ids) lightIds.add(id)
      }
      const zoneId = await createBridgeGroup(source, 'zone', { name: zoneName, archetype: 'other', childIds: [...lightIds] })
      if (isRotary) {
        setRotaryStates((prev) => ({ ...prev, [rid]: { ...prev[rid], resolvedZoneId: zoneId } }))
      } else {
        setButtonStates((prev) => ({ ...prev, [rid]: { ...prev[rid], resolvedZoneId: zoneId } }))
      }
      setZoneNameTarget(null)
      void handleSave()
    } catch (err) {
      setZoneError(err instanceof Error ? humanizeBridgeError(err.message) : 'Failed to create the zone.')
    } finally {
      setCreatingZone(false)
    }
  }

  const handleCreateInstance = async () => {
    if (!device || !(siblingInstance || builtInTemplate)) return
    setCreatingInstance(true)
    setCreateInstanceError(null)
    try {
      const newButtonRids = device.services?.filter((s) => s.rtype === 'button').map((s) => s.rid) ?? []
      const newRotaryRids = device.services?.filter((s) => s.rtype === 'relative_rotary').map((s) => s.rid) ?? []

      const scriptId = siblingInstance?.script_id ?? TAP_DIAL_SCRIPT_ID
      const buttons: Record<string, TapDialButtonConfig> = {}
      const rotaries: Record<string, NonNullable<TapDialConfiguration['rotaries']>[string]> = {}

      if (siblingInstance) {
        const siblingConfig = siblingInstance.configuration as TapDialConfiguration
        const siblingButtonConfigs = Object.values(siblingConfig.buttons ?? {})
        const siblingRotaryConfigs = Object.values(siblingConfig.rotaries ?? {})
        newButtonRids.forEach((rid, i) => {
          const template = siblingButtonConfigs[i] ?? siblingButtonConfigs[0]
          if (template) buttons[rid] = template
        })
        newRotaryRids.forEach((rid, i) => {
          const template = siblingRotaryConfigs[i] ?? siblingRotaryConfigs[0]
          if (template) rotaries[rid] = template
        })
      } else if (builtInTemplate) {
        const where = [{ group: { rid: roomId || rooms[0]?.id, rtype: 'room' as const } }]
        newButtonRids.forEach((rid) => {
          buttons[rid] = { ...builtInTemplate.buttonConfig, where } as TapDialButtonConfig
        })
        newRotaryRids.forEach((rid) => {
          rotaries[rid] = { ...builtInTemplate.rotaryConfig, where } as NonNullable<TapDialConfiguration['rotaries']>[string]
        })
      }

      const newInstance = await createBridgeBehaviorInstance(source, {
        script_id: scriptId,
        enabled: true,
        metadata: { name: `${(name || deviceName).trim()} behavior` },
        configuration: {
          device: { rid: deviceId, rtype: 'device' },
          model_id: device.product_data?.model_id,
          buttons,
          rotaries,
        },
      })

      const instances = await getBridgeBehaviorInstances(source)
      setAllInstances(instances)
      const created = instances.find((i) => i.id === newInstance) ?? null
      setInstance(created)
      const createdConfig = created?.configuration as TapDialConfiguration | undefined
      const seeded: Record<string, ButtonTargetState> = {}
      for (const rid of newButtonRids) seeded[rid] = seedButtonState(createdConfig?.buttons?.[rid])
      setButtonStates(seeded)
      const seededRotaries: Record<string, ButtonTargetState> = {}
      for (const rid of newRotaryRids) seededRotaries[rid] = seedButtonState(createdConfig?.rotaries?.[rid])
      setRotaryStates(seededRotaries)
      setTouchedTargetRids(new Set())
      setPendingTimeBasedByButton({})
      setPendingLongPressTimeBasedByButton({})
      setPendingLongPressActionByButton({})
      setPendingSingleSceneByButton({})
      setPendingSceneCycleByButton({})
      setPendingShortPressActionByButton({})
      setPendingLongPressSingleSceneByButton({})
      setPendingDimOffActionByButton({})
      setPendingDimOnByButton({})
      setPendingTimeBasedSmartOnOffByButton({})
      setPendingLongPressTimeBasedSmartOnOffByButton({})
      setPendingSceneCycleSmartOnOffByButton({})
      setPendingSingleSceneSmartOnOffByButton({})
      setPendingLongPressSingleSceneSmartOnOffByButton({})
    } catch (err) {
      setCreateInstanceError(err instanceof Error ? humanizeBridgeError(err.message) : 'Failed to set up this switch.')
    } finally {
      setCreatingInstance(false)
    }
  }

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <h3>Switch settings</h3>

      {loading && <p role="status">Loading…</p>}
      {error && (
        <p role="alert" className="field">
          {error}
        </p>
      )}

      {!loading && !error && (
        <>
          <label className="field">
            <span>Name</span>
            <input type="text" name="switch-edit-name" value={name} onChange={(e) => setName(e.target.value)} />
          </label>

          <label className="field">
            <span>Room</span>
            <select name="switch-edit-room" value={roomId} onChange={(e) => setRoomId(e.target.value)}>
              <option value="">— None —</option>
              {rooms.map((room) => (
                <option key={room.id} value={room.id}>
                  {room.metadata?.name ?? room.id}
                </option>
              ))}
            </select>
          </label>

          {!instance && (siblingInstance || builtInTemplate) && (
            <>
              <p className="field-hint">
                No button configuration found yet -- HeyHue can set this up itself,{' '}
                {siblingInstance
                  ? <>copying the same setup another {switchModelLabel(device?.product_data?.model_id)} on this bridge already uses</>
                  : <>using HeyHue's own built-in default for a {switchModelLabel(device?.product_data?.model_id)}</>}{' '}
                (you can then adjust each button's room/scene below).
              </p>
              <button type="button" onClick={() => void handleCreateInstance()} disabled={creatingInstance}>
                {creatingInstance ? 'Setting up…' : 'Set up buttons'}
              </button>
              {createInstanceError && (
                <p role="alert" className="field">
                  {createInstanceError}
                </p>
              )}
            </>
          )}

          {!instance && !siblingInstance && !builtInTemplate && (
            <p className="field-hint">
              No button configuration found yet, and HeyHue doesn't have a built-in default for a{' '}
              {switchModelLabel(device?.product_data?.model_id)} yet, nor is another one configured on this bridge to
              copy -- set this one up once in the Hue app, then come back here. Once you do, every other one of the
              same model can skip the Hue app from then on.
            </p>
          )}

          {instance && config && (
            <div className="entry-list">
              <fieldset className="field">
                <legend>Buttons</legend>
                <div className="switch-button-tile-grid">
                  {buttonRids.map((rid, i) => (
                    <button
                      key={rid}
                      type="button"
                      ref={(el) => {
                        buttonRowRefs.current[rid] = el
                      }}
                      className={`tile-button switch-button-tile${activeTileRid === rid ? ' active' : ''}${
                        showIncompleteErrors && incompleteButtonRids.has(rid) ? ' switch-button-tile-error' : ''
                      }`}
                      aria-label={`${BUTTON_ORDINALS[i] ?? `Button ${i + 1}`} button`}
                      onClick={() => setActiveTileRidState(rid)}
                    >
                      <span className="switch-button-dots" aria-hidden="true">
                        {Array.from({ length: i + 1 }, (_, dotIndex) => (
                          <span key={dotIndex} className="switch-button-dot" />
                        ))}
                      </span>
                    </button>
                  ))}

                  {rotaryRids.map((rid, i) => (
                    <button
                      key={rid}
                      type="button"
                      className={`tile-button switch-button-tile switch-rotary-tile${activeTileRid === rid ? ' active' : ''}`}
                      style={{ gridColumn: 3 + i, gridRow: '1 / span 2' }}
                      aria-label={rotaryRids.length > 1 ? `${BUTTON_ORDINALS[i] ?? `Rotary ${i + 1}`} rotary` : 'Rotary'}
                      onClick={() => setActiveTileRidState(rid)}
                    >
                      <span className="switch-rotary-ring-icon" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </fieldset>

              {buttonRids.map((rid) => {
                const state = buttonStates[rid]
                if (!state) return null

                const pressOptionId = currentOptionId(
                  rid,
                  'press',
                  config?.buttons?.[rid],
                  pendingTimeBasedByButton,
                  pendingLongPressTimeBasedByButton,
                  pendingLongPressActionByButton,
                  pendingSingleSceneByButton,
                  pendingSceneCycleByButton,
                  pendingShortPressActionByButton,
                  pendingLongPressSingleSceneByButton,
                )
                const pressHoldOptionId = currentOptionId(
                  rid,
                  'pressHold',
                  config?.buttons?.[rid],
                  pendingTimeBasedByButton,
                  pendingLongPressTimeBasedByButton,
                  pendingLongPressActionByButton,
                  pendingSingleSceneByButton,
                  pendingSceneCycleByButton,
                  pendingShortPressActionByButton,
                  pendingLongPressSingleSceneByButton,
                )
                const pressLabel = pressOptionId ? (pressOptionName('press', pressOptionId) ?? pressOptionId) : null
                const pressHoldLabel = pressHoldOptionId
                  ? (pressOptionName('pressHold', pressHoldOptionId) ?? pressHoldOptionId)
                  : null
                const showError = showIncompleteErrors && incompleteButtonRids.has(rid)

                return (
                  <div key={rid} className="entry-item" hidden={activeTileRid !== rid}>
                    <div className="switch-action-type-row">
                      <button
                        type="button"
                        className={state.actionType === 'lamps' ? 'selected' : undefined}
                        onClick={() => selectActionType(rid, 'lamps')}
                      >
                        Lamps
                      </button>
                      <button
                        type="button"
                        className={state.actionType === 'automation' ? 'selected' : undefined}
                        onClick={() => selectActionType(rid, 'automation')}
                      >
                        Automation
                      </button>
                    </div>

                    {showError && state.actionType === null && (
                      <p role="alert" className="switch-press-error">
                        Pick Lamps or Automation for this button before saving.
                      </p>
                    )}

                    {state.actionType === 'automation' && (
                      <p className="field-hint">Setting up an automation here isn't built yet.</p>
                    )}

                    {state.actionType === 'lamps' && (
                      <>
                        {renderTargetPicker(rid, state, setButtonStates)}

                        <div className="switch-press-row">
                          <button type="button" onClick={() => setPressTarget({ rid, kind: 'press' })}>
                            Press
                          </button>
                          <button type="button" onClick={() => setPressTarget({ rid, kind: 'pressHold' })}>
                            Press and hold
                          </button>
                        </div>

                        <div className="switch-press-summary-row">
                          <span>
                            Press:{' '}
                            {pressLabel ?? (
                              <span
                                className="switch-press-summary-none"
                                role="button"
                                tabIndex={0}
                                onClick={() => setPressTarget({ rid, kind: 'press' })}
                                onKeyDown={(e: KeyboardEvent<HTMLSpanElement>) => {
                                  if (e.key !== 'Enter' && e.key !== ' ') return
                                  e.preventDefault()
                                  setPressTarget({ rid, kind: 'press' })
                                }}
                              >
                                none
                              </span>
                            )}
                          </span>
                          <span>
                            Press and hold:{' '}
                            {pressHoldLabel ?? (
                              <span
                                className="switch-press-summary-none"
                                role="button"
                                tabIndex={0}
                                onClick={() => setPressTarget({ rid, kind: 'pressHold' })}
                                onKeyDown={(e: KeyboardEvent<HTMLSpanElement>) => {
                                  if (e.key !== 'Enter' && e.key !== ' ') return
                                  e.preventDefault()
                                  setPressTarget({ rid, kind: 'pressHold' })
                                }}
                              >
                                none
                              </span>
                            )}
                          </span>
                        </div>

                        {showError && (
                          <p role="alert" className="switch-press-error">
                            {!pressLabel && !pressHoldLabel
                              ? 'Press and Press and hold both need a behavior chosen before saving.'
                              : !pressLabel
                                ? 'Press needs a behavior chosen before saving.'
                                : 'Press and hold needs a behavior chosen before saving.'}
                          </p>
                        )}
                      </>
                    )}
                  </div>
                )
              })}

              {rotaryRids.map((rid) => {
                const rotaryConfig = config.rotaries?.[rid]
                const state = rotaryStates[rid]
                if (!rotaryConfig || !state) return null
                const dimOffOptionId = currentDimOffOptionId(rid, rotaryConfig, pendingDimOffActionByButton)
                const dimOffLabel = dimOffOptionId ? (onDimOffOptionName(dimOffOptionId) ?? dimOffOptionId) : null
                const dimOnSelection = currentDimOnSelection(rid, rotaryConfig, pendingDimOnByButton)
                const dimOnLabel =
                  dimOnSelection?.kind === 'last_on'
                    ? 'Return to last state'
                    : dimOnSelection?.kind === 'scene'
                      ? `Recalls scene "${scenes.find((s) => s.id === dimOnSelection.sceneId)?.metadata?.name ?? dimOnSelection.sceneId}"`
                      : null
                return (
                  <div key={rid} className="entry-item" hidden={activeTileRid !== rid}>
                    {renderTargetPicker(rid, state, setRotaryStates, dimmableLightsByRoom)}

                    <div className="switch-press-row">
                      <button type="button" onClick={() => setRotaryTarget({ rid, kind: 'dimOff' })}>
                        When lights are on
                      </button>
                      <button type="button" onClick={() => setRotaryTarget({ rid, kind: 'dimOn' })}>
                        When lights are off
                      </button>
                    </div>

                    <div className="switch-press-summary-row">
                      <span>
                        When lights are on:{' '}
                        {dimOffLabel ?? (
                          <span
                            className="switch-press-summary-none"
                            role="button"
                            tabIndex={0}
                            onClick={() => setRotaryTarget({ rid, kind: 'dimOff' })}
                            onKeyDown={(e: KeyboardEvent<HTMLSpanElement>) => {
                              if (e.key !== 'Enter' && e.key !== ' ') return
                              e.preventDefault()
                              setRotaryTarget({ rid, kind: 'dimOff' })
                            }}
                          >
                            none
                          </span>
                        )}
                      </span>
                      <span>
                        When lights are off:{' '}
                        {dimOnLabel ?? (
                          <span
                            className="switch-press-summary-none"
                            role="button"
                            tabIndex={0}
                            onClick={() => setRotaryTarget({ rid, kind: 'dimOn' })}
                            onKeyDown={(e: KeyboardEvent<HTMLSpanElement>) => {
                              if (e.key !== 'Enter' && e.key !== ' ') return
                              e.preventDefault()
                              setRotaryTarget({ rid, kind: 'dimOn' })
                            }}
                          >
                            none
                          </span>
                        )}
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}

      {saveError && (
        <p role="alert" className="field">
          {saveError}
        </p>
      )}

      <div className="dialog-actions">
        <button type="button" onClick={() => dialogRef.current?.close()} disabled={saving}>
          Cancel
        </button>
        <button type="button" onClick={() => void handleSave()} disabled={saving || loading}>
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>


      <PressActionDialog
        open={pressTarget !== null}
        kind={pressTarget?.kind ?? 'press'}
        title={pressTarget?.kind === 'pressHold' ? 'Press and hold' : 'Press'}
        currentValueSummary={
          !pressTarget
            ? ''
            : pressTarget.kind === 'press'
              ? shortPressSummary(config?.buttons?.[pressTarget.rid], scenes)
              : longPressSummary(config?.buttons?.[pressTarget.rid], scenes)
        }
        initialSelectedOptionId={
          pressTarget
            ? currentOptionId(
                pressTarget.rid,
                pressTarget.kind,
                config?.buttons?.[pressTarget.rid],
                pendingTimeBasedByButton,
                pendingLongPressTimeBasedByButton,
                pendingLongPressActionByButton,
                pendingSingleSceneByButton,
                pendingSceneCycleByButton,
                pendingShortPressActionByButton,
                pendingLongPressSingleSceneByButton,
              )
            : null
        }
        timeFormat={timeFormat}
        targets={pressTargets}
        initialTimeSlots={
          pressTarget
            ? pressTarget.kind === 'press'
              ? (pendingTimeBasedByButton[pressTarget.rid] ??
                rawToSlots(config?.buttons?.[pressTarget.rid]?.on_short_release?.time_based_extended) ??
                seedDefaultSlots(pressTargets.length))
              : (pendingLongPressTimeBasedByButton[pressTarget.rid] ??
                rawToSlots(config?.buttons?.[pressTarget.rid]?.on_long_press?.time_based_extended) ??
                seedDefaultSlots(pressTargets.length))
            : []
        }
        initialSingleSceneIds={
          pressTarget
            ? pressTarget.kind === 'press'
              ? currentSingleSceneIds(pressTarget.rid, config?.buttons?.[pressTarget.rid], pendingSingleSceneByButton)
              : currentLongPressSingleSceneIds(pressTarget.rid, config?.buttons?.[pressTarget.rid], pendingLongPressSingleSceneByButton)
            : []
        }
        initialSceneCycleIds={
          pressTarget ? currentSceneCycleIds(pressTarget.rid, config?.buttons?.[pressTarget.rid], pendingSceneCycleByButton) : []
        }
        initialSmartOnOff={
          pressTarget
            ? currentSmartOnOff(
                pressTarget.rid,
                pressTarget.kind,
                config?.buttons?.[pressTarget.rid],
                pendingTimeBasedSmartOnOffByButton,
                pendingLongPressTimeBasedSmartOnOffByButton,
                pendingSceneCycleSmartOnOffByButton,
                pendingSingleSceneSmartOnOffByButton,
                pendingLongPressSingleSceneSmartOnOffByButton,
              )
            : false
        }
        scenes={scenes}
        scenePicker={{
          source,
          families: sceneFamilies,
          rooms,
          zones,
          devices,
          lights,
          onFamiliesChange: setSceneFamilies,
        }}
        onConfirmTimeBasedSlots={(slots, smartOnOff) => {
          if (!pressTarget) return
          const rid = pressTarget.rid
          if (pressTarget.kind === 'press') {
            setPendingTimeBasedByButton((prev) => ({ ...prev, [rid]: slots }))
            setPendingTimeBasedSmartOnOffByButton((prev) => ({ ...prev, [rid]: smartOnOff }))
            clearPendingEntry(setPendingSingleSceneByButton, rid)
            clearPendingEntry(setPendingSingleSceneSmartOnOffByButton, rid)
            clearPendingEntry(setPendingSceneCycleByButton, rid)
            clearPendingEntry(setPendingSceneCycleSmartOnOffByButton, rid)
            clearPendingEntry(setPendingShortPressActionByButton, rid)
          } else {
            setPendingLongPressTimeBasedByButton((prev) => ({ ...prev, [rid]: slots }))
            setPendingLongPressTimeBasedSmartOnOffByButton((prev) => ({ ...prev, [rid]: smartOnOff }))
            clearPendingEntry(setPendingLongPressActionByButton, rid)
            clearPendingEntry(setPendingLongPressSingleSceneByButton, rid)
            clearPendingEntry(setPendingLongPressSingleSceneSmartOnOffByButton, rid)
          }
        }}
        onConfirmSingleScene={(sceneIds, smartOnOff) => {
          if (!pressTarget) return
          const rid = pressTarget.rid
          if (pressTarget.kind === 'press') {
            setPendingSingleSceneByButton((prev) => ({ ...prev, [rid]: sceneIds }))
            setPendingSingleSceneSmartOnOffByButton((prev) => ({ ...prev, [rid]: smartOnOff }))
            clearPendingEntry(setPendingTimeBasedByButton, rid)
            clearPendingEntry(setPendingTimeBasedSmartOnOffByButton, rid)
            clearPendingEntry(setPendingSceneCycleByButton, rid)
            clearPendingEntry(setPendingSceneCycleSmartOnOffByButton, rid)
            clearPendingEntry(setPendingShortPressActionByButton, rid)
          } else {
            setPendingLongPressSingleSceneByButton((prev) => ({ ...prev, [rid]: sceneIds }))
            setPendingLongPressSingleSceneSmartOnOffByButton((prev) => ({ ...prev, [rid]: smartOnOff }))
            clearPendingEntry(setPendingLongPressTimeBasedByButton, rid)
            clearPendingEntry(setPendingLongPressTimeBasedSmartOnOffByButton, rid)
            clearPendingEntry(setPendingLongPressActionByButton, rid)
          }
        }}
        onConfirmSceneCycle={(sceneIds, smartOnOff) => {
          if (!pressTarget || pressTarget.kind !== 'press') return
          const rid = pressTarget.rid
          setPendingSceneCycleByButton((prev) => ({ ...prev, [rid]: sceneIds }))
          setPendingSceneCycleSmartOnOffByButton((prev) => ({ ...prev, [rid]: smartOnOff }))
          clearPendingEntry(setPendingTimeBasedByButton, rid)
          clearPendingEntry(setPendingTimeBasedSmartOnOffByButton, rid)
          clearPendingEntry(setPendingSingleSceneByButton, rid)
          clearPendingEntry(setPendingSingleSceneSmartOnOffByButton, rid)
          clearPendingEntry(setPendingShortPressActionByButton, rid)
        }}
        onConfirmShortPressAction={(action) => {
          if (!pressTarget || pressTarget.kind !== 'press') return
          const rid = pressTarget.rid
          setPendingShortPressActionByButton((prev) => ({ ...prev, [rid]: action }))
          clearPendingEntry(setPendingTimeBasedByButton, rid)
          clearPendingEntry(setPendingTimeBasedSmartOnOffByButton, rid)
          clearPendingEntry(setPendingSingleSceneByButton, rid)
          clearPendingEntry(setPendingSingleSceneSmartOnOffByButton, rid)
          clearPendingEntry(setPendingSceneCycleByButton, rid)
          clearPendingEntry(setPendingSceneCycleSmartOnOffByButton, rid)
        }}
        onConfirmLongPressAction={(action) => {
          if (!pressTarget || pressTarget.kind !== 'pressHold') return
          const rid = pressTarget.rid
          setPendingLongPressActionByButton((prev) => ({ ...prev, [rid]: action }))
          clearPendingEntry(setPendingLongPressTimeBasedByButton, rid)
          clearPendingEntry(setPendingLongPressTimeBasedSmartOnOffByButton, rid)
          clearPendingEntry(setPendingLongPressSingleSceneByButton, rid)
          clearPendingEntry(setPendingLongPressSingleSceneSmartOnOffByButton, rid)
        }}
        onClose={() => setPressTarget(null)}
      />

      <OnDimOffDialog
        open={rotaryTarget?.kind === 'dimOff'}
        initialSelectedOptionId={
          rotaryTarget
            ? currentDimOffOptionId(rotaryTarget.rid, config?.rotaries?.[rotaryTarget.rid], pendingDimOffActionByButton)
            : null
        }
        onConfirm={(action) => {
          if (!rotaryTarget) return
          setPendingDimOffActionByButton((prev) => ({ ...prev, [rotaryTarget.rid]: action }))
        }}
        onClose={() => setRotaryTarget(null)}
      />

      <OnDimOnDialog
        open={rotaryTarget?.kind === 'dimOn'}
        initialSelection={
          rotaryTarget ? currentDimOnSelection(rotaryTarget.rid, config?.rotaries?.[rotaryTarget.rid], pendingDimOnByButton) : null
        }
        scenes={scopedSceneOptions}
        onConfirm={(selection) => {
          if (!rotaryTarget) return
          setPendingDimOnByButton((prev) => ({ ...prev, [rotaryTarget.rid]: selection }))
        }}
        onClose={() => setRotaryTarget(null)}
      />

      <CreateZoneDialog
        open={zoneNameTarget !== null}
        defaultName={zoneNameTarget ? suggestedZoneName() : ''}
        creating={creatingZone}
        error={zoneError}
        onCreate={(zoneName) => void handleCreateZone(zoneName)}
        onClose={() => setZoneNameTarget(null)}
      />
    </dialog>
  )
}
