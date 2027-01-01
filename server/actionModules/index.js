import { alexaModule } from './alexa.js'
import { emailModule } from './email.js'
import { overlayModule } from './overlay.js'
import { pagerdutyModule } from './pagerduty.js'
import { telegramModule } from './telegram.js'

export const ACTION_MODULES = [pagerdutyModule, telegramModule, emailModule, overlayModule, alexaModule]

export function getActionModule(id) {
  return ACTION_MODULES.find((m) => m.id === id) ?? null
}

export function listActionModuleMetadata() {
  return ACTION_MODULES.map(({ id, label, setupHint, setupUrl, configSchema }) => ({
    id,
    label,
    setupHint,
    setupUrl,
    configSchema,
  }))
}
