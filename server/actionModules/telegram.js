export async function sendTelegramMessage(botToken, chatId, text) {
  const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text }),
  })
  if (!res.ok) throw new Error(`Telegram responded ${res.status}: ${await res.text()}`)
}

export const telegramModule = {
  id: 'telegram',
  label: 'Telegram',
  setupHint:
    'Message @BotFather in Telegram to create a free bot and get its token, then message your new bot once (search its @username, send anything -- a bot can\'t message first, so it has no chat ID for you until you do). To find that ID afterwards, open https://api.telegram.org/bot<your token>/getUpdates in a browser and read result[0].message.chat.id from the JSON it returns -- if that array comes back empty, double-check you messaged the right bot (its username/"bot" badge should match the one this token belongs to) and try again.',
  setupUrl: 'https://core.telegram.org/bots',
  configSchema: [
    { key: 'botToken', label: 'Bot token', type: 'secret', required: true, scope: 'service' },
    {
      key: 'chatId',
      label: 'Chat ID',
      type: 'text',
      required: true,
      placeholder: 'e.g. 123456789, or a group chat’s own (usually negative) id',
    },
    { key: 'message', label: 'Message', type: 'text' },
    {
      key: 'inboundEnabled',
      label: 'Enable inbound commands (/rooms, /lights, /on, /off)',
      type: 'boolean',
      scope: 'service',
    },
    {
      key: 'controlChatId',
      label: 'Allow commands from this chat ID',
      type: 'text',
      required: false,
      scope: 'service',
      placeholder: 'Your own chat ID (see hint) -- required above for inbound commands to actually do anything',
    },
  ],
  async send(config, context) {
    await sendTelegramMessage(
      config.botToken,
      config.chatId,
      config.message?.trim() ||
        JSON.stringify({ automation: context.automationName ?? null, event: context.item ?? null, triggeredAt: context.triggeredAt }, null, 2),
    )
  },
}
