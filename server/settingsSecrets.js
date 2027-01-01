import { ACTION_MODULES } from './actionModules/index.js'
import { decryptSecret, encryptSecret, SECRET_PLACEHOLDER } from './secretCrypto.js'

export const FLAT_SECRET_SETTINGS_KEYS = new Set(['newRelicLicenseKey', 'pairingTokenEncrypted'])

export function secretFieldKeysForModule(moduleId) {
  const module = ACTION_MODULES.find((m) => m.id === moduleId)
  return new Set((module?.configSchema ?? []).filter((field) => field.type === 'secret').map((field) => field.key))
}

export function maskSettingsForResponse(settings) {
  const masked = { ...settings }
  for (const key of FLAT_SECRET_SETTINGS_KEYS) {
    masked[key] = settings[key] ? SECRET_PLACEHOLDER : ''
  }
  const serviceConfig = settings.actionModuleServiceConfig ?? {}
  masked.actionModuleServiceConfig = Object.fromEntries(
    Object.entries(serviceConfig).map(([moduleId, moduleConfig]) => {
      const secretKeys = secretFieldKeysForModule(moduleId)
      const maskedModuleConfig = { ...moduleConfig }
      for (const key of secretKeys) maskedModuleConfig[key] = moduleConfig[key] ? SECRET_PLACEHOLDER : ''
      return [moduleId, maskedModuleConfig]
    }),
  )
  return masked
}

export function encryptIncomingSecret(incomingValue, existingStoredValue) {
  if (!incomingValue || incomingValue === SECRET_PLACEHOLDER) return existingStoredValue ?? ''
  return encryptSecret(incomingValue)
}

export function decryptModuleServiceConfig(moduleId, rawConfig) {
  const secretKeys = secretFieldKeysForModule(moduleId)
  const decrypted = { ...rawConfig }
  for (const key of secretKeys) {
    if (rawConfig?.[key]) decrypted[key] = decryptSecret(rawConfig[key])
  }
  return decrypted
}

export function decryptFlatSecret(rawValue) {
  return rawValue ? decryptSecret(rawValue) : ''
}
