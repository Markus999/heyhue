import { getBridge, getSetting, listBridges, setSetting } from './db.js'
import { fetchV2Resource } from './discovery.js'
import { releaseLights } from './lightRelease.js'
import { recordTelegramCommand } from './newrelicIntegration.js'
import { decryptModuleServiceConfig } from './settingsSecrets.js'
import { sendTelegramMessage } from './actionModules/telegram.js'

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

class TelegramApiError extends Error {
  constructor(description, errorCode) {
    super(description)
    this.errorCode = errorCode
  }
}

function maybeDisableOnFatalError(err) {
  if (err.errorCode !== 401 && err.errorCode !== 404) return false
  const config = getSetting('actionModuleServiceConfig') ?? {}
  setSetting('actionModuleServiceConfig', {
    ...config,
    telegram: { ...config.telegram, inboundEnabled: false },
  })
  setSetting(
    'telegramInboundError',
    `Telegram bot token rejected (${err.errorCode} ${err.message}) -- inbound commands disabled automatically. Check the bot token in Settings -> Services and re-enable manually.`,
  )
  console.error(`[telegram-bot] fatal auth error (${err.errorCode}), inbound disabled:`, err.message)
  return true
}

function telegramConfig() {
  const raw = getSetting('actionModuleServiceConfig')?.telegram ?? {}
  return decryptModuleServiceConfig('telegram', raw)
}

function primaryBridge() {
  const bridgeId = listBridges()[0]?.bridgeId
  return bridgeId ? getBridge(bridgeId) : null
}

async function fetchCollection(bridge, resourceType) {
  const { status, body } = await fetchV2Resource(bridge.ip, resourceType, bridge.appKey)
  if (status >= 400) throw new Error(`Bridge responded ${status} for ${resourceType}`)
  return body.data ?? []
}

function findRooms(rooms, query) {
  const needle = query.trim().toLowerCase()
  return rooms.filter((room) => (room.metadata?.name ?? '').toLowerCase().includes(needle))
}

async function describeRooms(bridge) {
  const rooms = await fetchCollection(bridge, 'room')
  if (rooms.length === 0) return 'No rooms found on the bridge.'
  return rooms.map((room) => `• ${room.metadata?.name ?? '(unnamed)'}`).join('\n')
}

async function describeLights(bridge, roomQuery) {
  const [rooms, devices, lights] = await Promise.all([
    fetchCollection(bridge, 'room'),
    fetchCollection(bridge, 'device'),
    fetchCollection(bridge, 'light'),
  ])
  const deviceNameById = new Map(devices.map((device) => [device.id, device.metadata?.name ?? '(unnamed)']))

  let scopedLights = lights
  let scopeLabel = 'All lights'
  if (roomQuery) {
    const matches = findRooms(rooms, roomQuery)
    if (matches.length === 0) return `No room matching "${roomQuery}" -- known rooms:\n${await describeRooms(bridge)}`
    if (matches.length > 1) {
      return `Multiple rooms match "${roomQuery}": ${matches.map((room) => room.metadata?.name).join(', ')} -- be more specific.`
    }
    const room = matches[0]
    const deviceIds = new Set((room.children ?? []).filter((child) => child.rtype === 'device').map((child) => child.rid))
    scopedLights = lights.filter((light) => deviceIds.has(light.owner?.rid))
    scopeLabel = room.metadata?.name ?? scopeLabel
  }

  if (scopedLights.length === 0) return `${scopeLabel}: no lights found.`
  const lines = scopedLights.map((light) => {
    const name = deviceNameById.get(light.owner?.rid) ?? light.metadata?.name ?? '(unnamed)'
    return `• ${name} (${light.on?.on ? 'on' : 'off'})`
  })
  return `${scopeLabel}:\n${lines.join('\n')}`
}

async function roomLightIds(bridge, room) {
  const deviceIds = new Set((room.children ?? []).filter((child) => child.rtype === 'device').map((child) => child.rid))
  const devices = await fetchCollection(bridge, 'device')
  return devices
    .filter((device) => deviceIds.has(device.id))
    .flatMap((device) => (device.services ?? []).filter((service) => service.rtype === 'light').map((service) => service.rid))
}

async function releaseRoomLights(bridge, room) {
  const lightIds = await roomLightIds(bridge, room).catch((err) => {
    console.warn(`[telegram-bot] couldn't resolve the lights of ${room.id}, switching without releasing them:`, err.message)
    return []
  })
  if (lightIds.length === 0) return null
  const { failures, warnings } = await releaseLights(bridge, lightIds, { targetId: room.id })
  if (warnings.length > 0) console.warn('[telegram-bot] switching room despite:', warnings.join('; '))
  return failures.length > 0 ? `something driving its lights couldn't be stopped (${failures.join('; ')}).` : null
}

async function setRoomPower(bridge, roomQuery, on) {
  const rooms = await fetchCollection(bridge, 'room')
  const matches = findRooms(rooms, roomQuery)
  if (matches.length === 0) return `No room matching "${roomQuery}" -- known rooms:\n${await describeRooms(bridge)}`
  if (matches.length > 1) {
    return `Multiple rooms match "${roomQuery}": ${matches.map((room) => room.metadata?.name).join(', ')} -- be more specific.`
  }
  const room = matches[0]
  const groupedLight = (room.services ?? []).find((service) => service.rtype === 'grouped_light')
  if (!groupedLight) return `${room.metadata?.name ?? 'That room'} has no lights to control.`
  const releaseError = await releaseRoomLights(bridge, room)
  if (releaseError) return `Couldn't switch ${room.metadata?.name ?? 'the room'}: ${releaseError}`
  const { status, body } = await fetchV2Resource(bridge.ip, `grouped_light/${groupedLight.rid}`, bridge.appKey, {
    method: 'PUT',
    body: { on: { on } },
  })
  if (status >= 400) throw new Error(`Bridge responded ${status}: ${JSON.stringify(body)}`)
  return `${room.metadata?.name ?? 'Room'} turned ${on ? 'on' : 'off'}.`
}

const HELP_TEXT = [
  'Commands:',
  '/rooms -- list every room',
  '/lights [room] -- list lights, optionally filtered to one room',
  '/on <room> -- turn a room\'s lights on',
  '/off <room> -- turn a room\'s lights off',
].join('\n')

async function handleCommand(bridge, command, arg) {
  switch (command) {
    case '/start':
    case '/help':
      return HELP_TEXT
    case '/rooms':
      return describeRooms(bridge)
    case '/lights':
      return describeLights(bridge, arg)
    case '/on':
      return arg ? setRoomPower(bridge, arg, true) : 'Usage: /on <room>'
    case '/off':
      return arg ? setRoomPower(bridge, arg, false) : 'Usage: /off <room>'
    default:
      return `Unknown command "${command}".\n${HELP_TEXT}`
  }
}

let lastRegisteredToken = null
async function registerCommandsIfNeeded(botToken) {
  if (botToken === lastRegisteredToken) return
  try {
    await fetch(`https://api.telegram.org/bot${botToken}/setMyCommands`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        commands: [
          { command: 'rooms', description: 'List every room' },
          { command: 'lights', description: 'List lights, optionally "lights <room>"' },
          { command: 'on', description: 'Turn a room on, e.g. "on Badezimmer"' },
          { command: 'off', description: 'Turn a room off, e.g. "off Badezimmer"' },
          { command: 'help', description: 'Show these commands' },
        ],
      }),
    })
    lastRegisteredToken = botToken
  } catch (err) {
    console.error('[telegram-bot] failed to register commands:', err.message)
  }
}

async function processUpdate(botToken, controlChatId, update) {
  const text = update.message?.text?.trim()
  if (!text || !text.startsWith('/')) return
  if (String(update.message.chat?.id) !== controlChatId) return

  const [rawCommand, ...rest] = text.split(/\s+/)
  const command = rawCommand.split('@')[0].toLowerCase()
  const arg = rest.join(' ').trim() || undefined

  const bridge = primaryBridge()
  if (!bridge) {
    await sendTelegramMessage(botToken, controlChatId, 'No locally-paired bridge to control.')
    return
  }
  try {
    const reply = await handleCommand(bridge, command, arg)
    recordTelegramCommand(command, arg, true)
    await sendTelegramMessage(botToken, controlChatId, reply)
  } catch (err) {
    console.error('[telegram-bot] command failed:', err.message)
    recordTelegramCommand(command, arg, false, err.message)
    await sendTelegramMessage(botToken, controlChatId, `Error: ${err.message}`).catch(() => {})
  }
}

export async function startTelegramBot() {
  let offset

  for (;;) {
    try {
      const { botToken, controlChatId, inboundEnabled } = telegramConfig()
      if (!inboundEnabled || !botToken || !controlChatId) {
        offset = undefined
        await sleep(10_000)
        continue
      }

      await registerCommandsIfNeeded(botToken)

      if (offset === undefined) {
        const res = await fetch(`https://api.telegram.org/bot${botToken}/getUpdates?offset=-1`)
        const data = await res.json()
        if (!data.ok) throw new TelegramApiError(data.description ?? 'getUpdates failed', data.error_code)
        offset = data.result?.at(-1) ? data.result.at(-1).update_id + 1 : 0
        continue
      }

      const res = await fetch(`https://api.telegram.org/bot${botToken}/getUpdates?timeout=30&offset=${offset}`)
      const data = await res.json()
      if (!data.ok) throw new TelegramApiError(data.description ?? 'getUpdates failed', data.error_code)
      for (const update of data.result ?? []) {
        offset = update.update_id + 1
        await processUpdate(botToken, controlChatId, update)
      }
    } catch (err) {
      if (!maybeDisableOnFatalError(err)) {
        console.error('[telegram-bot] poll failed:', err.message)
        await sleep(5000)
      }
    }
  }
}
