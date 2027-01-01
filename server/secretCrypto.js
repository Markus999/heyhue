import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const KEY_FILE = path.join(__dirname, 'data', '.encryption.key')

const FORMAT_PREFIX = 'enc:v1:'

export const SECRET_PLACEHOLDER = '••••••••••'

let cachedKey = null

function getOrCreateEncryptionKey() {
  if (cachedKey) return cachedKey
  if (fs.existsSync(KEY_FILE)) {
    cachedKey = Buffer.from(fs.readFileSync(KEY_FILE, 'utf8').trim(), 'base64')
    return cachedKey
  }
  cachedKey = crypto.randomBytes(32)
  fs.writeFileSync(KEY_FILE, cachedKey.toString('base64'), { mode: 0o600 })
  return cachedKey
}

export function isEncryptedFormat(value) {
  return typeof value === 'string' && value.startsWith(FORMAT_PREFIX)
}

export function encryptSecret(plaintext) {
  const key = getOrCreateEncryptionKey()
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const authTag = cipher.getAuthTag()
  return FORMAT_PREFIX + Buffer.concat([iv, authTag, ciphertext]).toString('base64')
}

export function decryptSecret(stored) {
  if (!stored) return ''
  if (!stored.startsWith(FORMAT_PREFIX)) {
    throw new Error('Stored value is not in the expected encrypted-secret format -- re-save it via Settings.')
  }
  const key = getOrCreateEncryptionKey()
  const raw = Buffer.from(stored.slice(FORMAT_PREFIX.length), 'base64')
  const iv = raw.subarray(0, 12)
  const authTag = raw.subarray(12, 28)
  const ciphertext = raw.subarray(28)
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(authTag)
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
}
