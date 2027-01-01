export const alexaModule = {
  id: 'alexa',
  label: 'Alexa',
  setupHint:
    'Install the free "Voice Monkey" skill in the Alexa app and link your account, then add each Echo you want to announce on as a Speaker in the Voice Monkey dashboard -- that\'s where both the API token and each speaker\'s own device ID come from.',
  setupUrl: 'https://voicemonkey.io/docs/api/announcement',
  configSchema: [
    { key: 'apiToken', label: 'Voice Monkey API token', type: 'secret', required: true, scope: 'service' },
    {
      key: 'device',
      label: 'Speaker device ID',
      type: 'text',
      required: true,
      placeholder: 'e.g. living-room-echo -- from the Voice Monkey dashboard',
    },
    { key: 'message', label: 'Message', type: 'text', required: true },
  ],
  async send(config) {
    const res = await fetch('https://api-v3.voicemonkey.io/announce', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: config.apiToken,
        device: config.device,
        speech: config.message,
      }),
    })
    if (!res.ok) throw new Error(`Voice Monkey responded ${res.status}: ${await res.text()}`)
  },
}
