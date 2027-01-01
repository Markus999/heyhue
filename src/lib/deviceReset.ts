export interface ResetMethod {
  id: string
  title: string
  detail: string
  official: boolean
}

export const RESET_METHODS: ResetMethod[] = [
  {
    id: 'bridge-delete',
    title: 'Already paired to a bridge (maybe this one, maybe an old one)?',
    detail: "If it's still listed there, delete it first -- that alone resets it.",
    official: true,
  },
  {
    id: 'switch-proximity',
    title: 'Have a Hue Dimmer switch or Tap dial switch?',
    detail:
      "Hold it right next to the light, then hold the dimmer's top+bottom buttons together, or " +
      'the tap dial’s Setup button on the back, for 10+ seconds until the light flashes.',
    official: true,
  },
  {
    id: 'bluetooth-reset',
    title: 'Bluetooth-capable light (bought without a bridge, or a newer model)?',
    detail: 'In the official Hue app: Settings → Lights → Add lights → select it → Reset.',
    official: true,
  },
  {
    id: 'power-cycle',
    title: 'None of those apply?',
    detail:
      'Power-cycling the light off/on 5-6 times quickly (about a second each) is widely reported ' +
      'to knock it back into pairing mode.',
    official: false,
  },
  {
    id: 'battery-pin',
    title: 'Motion sensor or other battery accessory?',
    detail:
      'Look for a small inset Setup button (a pin/paperclip usually reaches it) and hold it for ' +
      'about 10 seconds, until the LED goes from red to blinking orange.',
    official: false,
  },
]

export interface ModelFamily {
  prefixes: string[]
  name: string
  methodIds: string[]
  note?: string
}

export const MODEL_FAMILIES: ModelFamily[] = [
  {
    prefixes: ['LCT', 'LTW', 'LWB'],
    name: 'Hue white/color bulb (Zigbee only, no Bluetooth)',
    methodIds: ['bridge-delete', 'switch-proximity', 'power-cycle'],
  },
  {
    prefixes: ['LCA', 'LTA', 'LWA'],
    name: 'Hue white/color bulb (Zigbee + Bluetooth)',
    methodIds: ['bridge-delete', 'switch-proximity', 'bluetooth-reset', 'power-cycle'],
  },
  {
    prefixes: ['LST'],
    name: 'Hue Lightstrip',
    methodIds: ['bridge-delete', 'switch-proximity', 'power-cycle'],
    note: 'Newer Bluetooth-capable lightstrips can also try the Bluetooth reset method.',
  },
  {
    prefixes: ['SML'],
    name: 'Hue Motion Sensor',
    methodIds: ['battery-pin'],
  },
]

export interface ModelLookupResult {
  family: ModelFamily
  methods: ResetMethod[]
}

export function lookupModel(rawInput: string): ModelLookupResult | null {
  const input = rawInput.trim().toUpperCase()
  if (!input) return null

  const family = MODEL_FAMILIES.find((f) => f.prefixes.some((prefix) => input.startsWith(prefix)))
  if (!family) return null

  const methods = family.methodIds
    .map((id) => RESET_METHODS.find((m) => m.id === id))
    .filter((m): m is ResetMethod => m !== undefined)
  return { family, methods }
}
