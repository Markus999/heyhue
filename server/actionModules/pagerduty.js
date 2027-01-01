export const pagerdutyModule = {
  id: 'pagerduty',
  label: 'PagerDuty',
  setupHint: 'Create a service in PagerDuty with a generic "Events API v2" integration to get its own integration/routing key.',
  setupUrl: 'https://developer.pagerduty.com/docs/events-api-v2/overview/',
  configSchema: [
    { key: 'routingKey', label: 'Integration key (routing key)', type: 'secret', required: true, scope: 'service' },
    {
      key: 'severity',
      label: 'Severity',
      type: 'select',
      options: ['critical', 'error', 'warning', 'info'],
      required: true,
    },
  ],
  async send(config, context) {
    const res = await fetch('https://events.pagerduty.com/v2/enqueue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        routing_key: config.routingKey,
        event_action: 'trigger',
        payload: {
          summary: `HeyHue automation "${context.automationName}" fired`,
          source: 'heyhue',
          severity: config.severity || 'warning',
          timestamp: context.triggeredAt,
        },
      }),
    })
    if (!res.ok) throw new Error(`PagerDuty responded ${res.status}: ${await res.text()}`)
  },
}
