const LOW_BATTERY_THRESHOLD = 20

export function BatteryIndicator({ level, state }: { level?: number; state?: string }) {
  const hasLevel = typeof level === 'number'
  const pct = hasLevel ? Math.max(0, Math.min(100, level)) : null
  const critical = state === 'critical'
  const low = critical || state === 'low' || (pct !== null && pct <= LOW_BATTERY_THRESHOLD)
  const fillWidth = pct !== null ? (pct / 100) * 16 : 0

  const label = pct !== null ? `${pct}%` : (state ?? 'unknown')
  const statusClass = critical ? 'battery-critical' : low ? 'battery-low' : 'battery-ok'

  return (
    <span className={`battery-indicator ${statusClass}`} title={`Battery: ${label}`}>
      <svg viewBox="0 0 26 12" width="26" height="12" aria-hidden="true">
        <rect x="0.5" y="0.5" width="21" height="11" rx="2" className="battery-outline" />
        <rect x="22.5" y="4" width="2.5" height="4" rx="1" className="battery-terminal" />
        {pct !== null && <rect x="3" y="3" width={fillWidth} height="6" rx="1" className="battery-fill" />}
      </svg>
      <span className="battery-percent">{label}</span>
    </span>
  )
}
