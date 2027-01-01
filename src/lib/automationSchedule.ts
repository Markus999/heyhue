export type WeekdayName = 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday'

export const WEEKDAY_OPTIONS: { day: WeekdayName; label: string }[] = [
  { day: 'monday', label: 'Mon' },
  { day: 'tuesday', label: 'Tue' },
  { day: 'wednesday', label: 'Wed' },
  { day: 'thursday', label: 'Thu' },
  { day: 'friday', label: 'Fri' },
  { day: 'saturday', label: 'Sat' },
  { day: 'sunday', label: 'Sun' },
]

const WEEKDAY_ORDER: WeekdayName[] = WEEKDAY_OPTIONS.map((o) => o.day)
const WEEKDAY_LABEL: Record<WeekdayName, string> = Object.fromEntries(WEEKDAY_OPTIONS.map((o) => [o.day, o.label])) as Record<
  WeekdayName,
  string
>

export function describeRecurrenceDays(days: string[]): string {
  const set = new Set(days)
  if (WEEKDAY_ORDER.every((d) => set.has(d)) && set.size === 7) return 'every day'
  if (set.size === 5 && ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'].every((d) => set.has(d))) return 'weekdays'
  if (set.size === 2 && set.has('saturday') && set.has('sunday')) return 'weekends'
  return WEEKDAY_ORDER.filter((d) => set.has(d))
    .map((d) => WEEKDAY_LABEL[d])
    .join(', ')
}
