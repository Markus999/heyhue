export type NoMotionAction = 'previous_state' | 'all_off' | 'do_nothing'

export interface MotionTargetState {
  allLamps: boolean
  roomIds: string[]
  existingZoneId: string
}

export function emptyMotionTargetState(): MotionTargetState {
  return { allLamps: false, roomIds: [], existingZoneId: '' }
}

export function buildMotionWhere(
  state: MotionTargetState,
  bridgeHomeId: string | null,
): { group: { rid: string; rtype: string } }[] | undefined {
  if (state.allLamps) return bridgeHomeId ? [{ group: { rid: bridgeHomeId, rtype: 'bridge_home' } }] : undefined
  if (state.existingZoneId) return [{ group: { rid: state.existingZoneId, rtype: 'zone' } }]
  if (state.roomIds.length > 0) return state.roomIds.map((rid) => ({ group: { rid, rtype: 'room' } }))
  return undefined
}

export function seedMotionTargetState(
  where: { group?: { rid: string; rtype: string } }[] | undefined,
  bridgeHomeId: string | null,
): MotionTargetState {
  if (!where || where.length === 0) return emptyMotionTargetState()
  if (where.length === 1 && where[0].group?.rtype === 'bridge_home' && where[0].group.rid === bridgeHomeId) {
    return { allLamps: true, roomIds: [], existingZoneId: '' }
  }
  if (where.length === 1 && where[0].group?.rtype === 'zone') {
    return { allLamps: false, roomIds: [], existingZoneId: where[0].group.rid }
  }
  return { allLamps: false, roomIds: where.filter((w) => w.group?.rtype === 'room').map((w) => w.group!.rid), existingZoneId: '' }
}

export interface MotionTimeSlotDraft {
  hour: number
  minute: number
  onMotionSceneByRoom: Record<string, string | null>
  doNotDisturb: boolean
  noMotion: { enabled: boolean; minutes: number; actionByRoom: Record<string, NoMotionAction> }
}

function minutesOfDay(slot: { hour: number; minute: number }): number {
  return slot.hour * 60 + slot.minute
}

export function sortMotionSlots(slots: MotionTimeSlotDraft[]): MotionTimeSlotDraft[] {
  return [...slots].sort((a, b) => minutesOfDay(a) - minutesOfDay(b))
}

export function motionSlotEnd(slots: MotionTimeSlotDraft[], index: number): { hour: number; minute: number } {
  const next = slots[(index + 1) % slots.length]
  return { hour: next.hour, minute: next.minute }
}

function nextFullHour(now: Date): { hour: number; minute: number } {
  return { hour: (now.getHours() + 1) % 24, minute: 0 }
}

function emptySceneByRoom(roomIds: string[]): Record<string, string | null> {
  return Object.fromEntries(roomIds.map((rid) => [rid, null]))
}

function defaultNoMotionActionByRoom(roomIds: string[]): Record<string, NoMotionAction> {
  return Object.fromEntries(roomIds.map((rid) => [rid, 'all_off' as NoMotionAction]))
}

export function seedDefaultMotionSlots(roomIds: string[], now: Date = new Date()): MotionTimeSlotDraft[] {
  const first = nextFullHour(now)
  const secondMinutes = (minutesOfDay(first) + 12 * 60) % (24 * 60)
  const second = { hour: Math.floor(secondMinutes / 60), minute: secondMinutes % 60 }
  const makeSlot = (t: { hour: number; minute: number }): MotionTimeSlotDraft => ({
    ...t,
    onMotionSceneByRoom: emptySceneByRoom(roomIds),
    doNotDisturb: false,
    noMotion: { enabled: false, minutes: 5, actionByRoom: defaultNoMotionActionByRoom(roomIds) },
  })
  return [makeSlot(first), makeSlot(second)]
}

export function newMotionSlotForNow(roomIds: string[], now: Date = new Date()): MotionTimeSlotDraft {
  return {
    hour: now.getHours(),
    minute: now.getMinutes(),
    onMotionSceneByRoom: emptySceneByRoom(roomIds),
    doNotDisturb: false,
    noMotion: { enabled: false, minutes: 5, actionByRoom: defaultNoMotionActionByRoom(roomIds) },
  }
}

export function findDuplicateMotionStartIndex(slots: MotionTimeSlotDraft[], hour: number, minute: number, ignoreIndex?: number): number {
  return slots.findIndex((s, i) => i !== ignoreIndex && s.hour === hour && s.minute === minute)
}

type RawMotionAction = { action: string | { recall: { rid: string; rtype: string } } }

export interface MotionTimeslotsRaw {
  timeslots: {
    start_time: { time: { hour: number; minute: number }; type: 'time' }
    on_motion: { recall_single: RawMotionAction[] }
    on_no_motion?: { after: { minutes: number }; recall_single: RawMotionAction[] }
    do_not_disturb?: boolean
  }[]
}

export function motionSlotsToRaw(slots: MotionTimeSlotDraft[], roomIds: string[]): MotionTimeslotsRaw {
  return {
    timeslots: sortMotionSlots(slots).map((s) => ({
      start_time: { time: { hour: s.hour, minute: s.minute }, type: 'time' },
      on_motion: {
        recall_single: roomIds.map((rid) => ({
          action: { recall: { rid: s.onMotionSceneByRoom[rid] ?? '', rtype: 'scene' } },
        })),
      },
      ...(s.noMotion.enabled
        ? {
            on_no_motion: {
              after: { minutes: s.noMotion.minutes },
              recall_single: roomIds.map((rid) => ({ action: s.noMotion.actionByRoom[rid] ?? 'all_off' })),
            },
          }
        : {}),
      ...(s.doNotDisturb ? { do_not_disturb: true } : {}),
    })),
  }
}

export function rawToMotionSlots(raw: MotionTimeslotsRaw | undefined, roomIds: string[]): MotionTimeSlotDraft[] | null {
  if (!raw?.timeslots || raw.timeslots.length === 0) return null
  return sortMotionSlots(
    raw.timeslots.map((t) => {
      const onMotionSceneByRoom: Record<string, string | null> = {}
      roomIds.forEach((rid, i) => {
        const action = t.on_motion?.recall_single?.[i]?.action
        onMotionSceneByRoom[rid] = typeof action === 'object' && action.recall ? action.recall.rid : null
      })
      const actionByRoom: Record<string, NoMotionAction> = {}
      roomIds.forEach((rid, i) => {
        const action = t.on_no_motion?.recall_single?.[i]?.action
        actionByRoom[rid] = (typeof action === 'string' ? action : 'all_off') as NoMotionAction
      })
      return {
        hour: t.start_time.time.hour,
        minute: t.start_time.time.minute,
        onMotionSceneByRoom,
        doNotDisturb: t.do_not_disturb ?? false,
        noMotion: { enabled: t.on_no_motion !== undefined, minutes: t.on_no_motion?.after?.minutes ?? 5, actionByRoom },
      }
    }),
  )
}

export const NO_MOTION_ACTION_LABELS: Record<NoMotionAction, string> = {
  previous_state: 'Return to the previous state',
  all_off: 'Turn off',
  do_nothing: 'Do nothing',
}
