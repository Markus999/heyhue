export const TAP_DIAL_SCRIPT_ID = '67d9395b-4403-42cc-b5f0-740b699d67c6'

interface TapDialBuiltInTemplate {
  buttonConfig: Record<string, unknown>
  rotaryConfig: Record<string, unknown>
}

const TAP_DIAL_BUILT_IN_TEMPLATE: TapDialBuiltInTemplate = {
  buttonConfig: {
    on_short_release: { action: 'all_off' },
    on_long_press: { action: 'all_off' },
  },
  rotaryConfig: {
    on_dim_off: { action: 'all_off' },
    on_dim_on: { recall_single: [{ action: 'last_on' }] },
  },
}

const BUILT_IN_TEMPLATES_BY_MODEL: Record<string, TapDialBuiltInTemplate> = {
  RDM002: TAP_DIAL_BUILT_IN_TEMPLATE,
}

export function builtInSwitchTemplateFor(modelId: string | undefined): TapDialBuiltInTemplate | null {
  return modelId ? (BUILT_IN_TEMPLATES_BY_MODEL[modelId] ?? null) : null
}
