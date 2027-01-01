const values = new Map()

export function updateSensorValue(item) {
  if (!item || typeof item.id !== 'string') return
  switch (item.type) {
    case 'temperature': {
      if (item.temperature?.temperature_valid === false) return
      if (typeof item.temperature?.temperature !== 'number') return
      values.set(item.id, { type: 'temperature', value: item.temperature.temperature, updatedAt: Date.now() })
      return
    }
    case 'light_level': {
      if (item.light?.light_level_valid === false) return
      if (typeof item.light?.light_level !== 'number') return
      values.set(item.id, { type: 'light_level', value: item.light.light_level, updatedAt: Date.now() })
      return
    }
    case 'motion': {
      if (item.motion?.motion_valid === false) return
      if (typeof item.motion?.motion !== 'boolean') return
      values.set(item.id, { type: 'motion', value: item.motion.motion, updatedAt: Date.now() })
      return
    }
    case 'contact': {
      if (!item.contact_report) return
      values.set(item.id, { type: 'contact', value: item.contact_report.state === 'contact', updatedAt: Date.now() })
      return
    }
    case 'tamper': {
      const isTampered = Array.isArray(item.tamper_reports) && item.tamper_reports.some((r) => r.state === 'tampered')
      values.set(item.id, { type: 'tamper', value: isTampered, updatedAt: Date.now() })
      return
    }
    default:
      return
  }
}

export function getSensorValue(resourceId) {
  return values.get(resourceId) ?? null
}

export function getAveragedNumeric(resourceIds) {
  const known = resourceIds.map((id) => values.get(id)).filter((v) => v && typeof v.value === 'number')
  if (known.length === 0) return null
  return known.reduce((sum, v) => sum + v.value, 0) / known.length
}

export function getAnyBinary(resourceIds) {
  const known = resourceIds.map((id) => values.get(id)).filter((v) => v && typeof v.value === 'boolean')
  if (known.length === 0) return null
  return known.some((v) => v.value === true)
}

export async function seedFromBridge(bridge, fetchV2Resource) {
  const types = ['temperature', 'light_level', 'motion', 'contact', 'tamper']
  await Promise.all(
    types.map(async (type) => {
      try {
        const { body } = await fetchV2Resource(bridge.ip, type, bridge.appKey)
        for (const item of body?.data ?? []) updateSensorValue(item)
      } catch {
      }
    }),
  )
}
