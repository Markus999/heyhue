export interface TimeSlotDraft {
  hour: number
  minute: number
  sceneIds: (string | null)[]
}

function minutesOfDay(slot: { hour: number; minute: number }): number {
  return slot.hour * 60 + slot.minute
}

export function sortSlots(slots: TimeSlotDraft[]): TimeSlotDraft[] {
  return [...slots].sort((a, b) => minutesOfDay(a) - minutesOfDay(b))
}

export function slotEnd(slots: TimeSlotDraft[], index: number): { hour: number; minute: number } {
  const next = slots[(index + 1) % slots.length]
  return { hour: next.hour, minute: next.minute }
}

function nextFullHour(now: Date): { hour: number; minute: number } {
  return { hour: (now.getHours() + 1) % 24, minute: 0 }
}

function emptySceneIds(targetCount: number): (string | null)[] {
  return Array.from({ length: Math.max(1, targetCount) }, () => null)
}

export function seedDefaultSlots(targetCount: number, now: Date = new Date()): TimeSlotDraft[] {
  const first = nextFullHour(now)
  const secondMinutes = (minutesOfDay(first) + 12 * 60) % (24 * 60)
  const second = { hour: Math.floor(secondMinutes / 60), minute: secondMinutes % 60 }
  return [
    { ...first, sceneIds: emptySceneIds(targetCount) },
    { ...second, sceneIds: emptySceneIds(targetCount) },
  ]
}

export function newSlotForNow(targetCount: number, now: Date = new Date()): TimeSlotDraft {
  return { hour: now.getHours(), minute: now.getMinutes(), sceneIds: emptySceneIds(targetCount) }
}

export function findDuplicateStartIndex(slots: TimeSlotDraft[], hour: number, minute: number, ignoreIndex?: number): number {
  return slots.findIndex((s, i) => i !== ignoreIndex && s.hour === hour && s.minute === minute)
}

export function formatTime(hour: number, minute: number, format: '24h' | '12h'): string {
  const mm = String(minute).padStart(2, '0')
  if (format === '24h') return `${String(hour).padStart(2, '0')}:${mm}`
  const period = hour < 12 ? 'AM' : 'PM'
  const h12 = hour % 12 === 0 ? 12 : hour % 12
  return `${h12}:${mm} ${period}`
}

export interface TimeBasedExtendedRaw {
  slots: { actions?: { action?: { recall?: { rid: string; rtype: string } } }[]; start_time: { hour: number; minute: number } }[]
  with_off?: { enabled: boolean }
}

export function slotsToRaw(slots: TimeSlotDraft[], smartOnOff: boolean): TimeBasedExtendedRaw {
  return {
    slots: sortSlots(slots).map((s) => ({
      actions: s.sceneIds.map((sceneId) => ({ action: { recall: { rid: sceneId ?? '', rtype: 'scene' } } })),
      start_time: { hour: s.hour, minute: s.minute },
    })),
    with_off: { enabled: smartOnOff },
  }
}

export function rawToSlots(raw: TimeBasedExtendedRaw | undefined): TimeSlotDraft[] | null {
  if (!raw?.slots || raw.slots.length === 0) return null
  return sortSlots(
    raw.slots.map((s) => ({
      hour: s.start_time.hour,
      minute: s.start_time.minute,
      sceneIds: s.actions && s.actions.length > 0 ? s.actions.map((a) => a.action?.recall?.rid ?? null) : [null],
    })),
  )
}
