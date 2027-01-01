import { broadcastOverlay } from '../overlayBroadcast.js'

export const overlayModule = {
  id: 'overlay',
  label: 'Overlay',
  configSchema: [
    { key: 'message', label: 'Message', type: 'text' },
  ],
  async send(config, context) {
    const message =
      config.message?.trim() ||
      JSON.stringify({ automation: context.automationName ?? null, event: context.item ?? null, triggeredAt: context.triggeredAt }, null, 2)
    broadcastOverlay(message)
  },
}
