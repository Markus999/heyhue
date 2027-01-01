'use strict'

const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { DatabaseSync } = require('node:sqlite')

const DB_FILE = path.join(__dirname, 'data', '.heyhue.db')
const KEY_FILE = path.join(__dirname, 'data', '.encryption.key')
const FORMAT_PREFIX = 'enc:v1:'

function decryptSecret(stored) {
  if (!stored || !stored.startsWith(FORMAT_PREFIX)) return ''
  const key = Buffer.from(fs.readFileSync(KEY_FILE, 'utf8').trim(), 'base64')
  const raw = Buffer.from(stored.slice(FORMAT_PREFIX.length), 'base64')
  const iv = raw.subarray(0, 12)
  const authTag = raw.subarray(12, 28)
  const ciphertext = raw.subarray(28)
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(authTag)
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
}

function readNewRelicSettings() {
  try {
    const db = new DatabaseSync(DB_FILE, { readOnly: true })
    try {
      const row = (key) => db.prepare('SELECT value FROM settings WHERE key = ?').get(key)
      const parse = (key) => {
        const found = row(key)
        return found ? JSON.parse(found.value) : undefined
      }
      return {
        enabled: parse('newRelicEnabled'),
        licenseKey: parse('newRelicLicenseKey'),
        appName: parse('newRelicAppName'),
      }
    } finally {
      db.close()
    }
  } catch {
    return {}
  }
}

const settings = readNewRelicSettings()

const enabled = settings.enabled !== undefined ? settings.enabled : false
let storedLicenseKey = ''
try {
  storedLicenseKey = settings.licenseKey ? decryptSecret(settings.licenseKey) : ''
} catch {
  storedLicenseKey = ''
}
const licenseKey = storedLicenseKey || process.env.NEW_RELIC_LICENSE_KEY || ''
const appName = settings.appName || process.env.NEW_RELIC_APP_NAME || 'HeyHue Backend'

exports.config = {
  agent_enabled: enabled,
  app_name: [appName],
  license_key: licenseKey,
  logging: {
    level: 'info',
    filepath: (() => {
      const dir = path.join(__dirname, 'data', 'logs')
      fs.mkdirSync(dir, { recursive: true })
      return path.join(dir, 'newrelic_agent.log')
    })(),
  },
  instrumentation: {
    timers: {
      enabled: false,
    },
  },
  error_collector: {
    ignore_messages: {
      Error: ['DEP0205'],
    },
  },
  allow_all_headers: true,
  attributes: {
    exclude: [
      'request.headers.cookie',
      'request.headers.authorization',
      'request.headers.proxyAuthorization',
      'request.headers.setCookie*',
      'request.headers.x*',
      'request.headers.hueApplicationKey',
      'response.headers.cookie',
      'response.headers.authorization',
      'response.headers.proxyAuthorization',
      'response.headers.setCookie*',
      'response.headers.x*',
    ],
  },
}
