import { useState } from 'react'
import { resolveGroupLightIds, type BridgeGroup, type BridgeLightRef, type Device } from '../lib/bridgeSource'

export interface SceneTargetSelection {
  type: 'room' | 'zone'
  ids: string[]
}

interface SceneTargetPickerProps {
  rooms: BridgeGroup[]
  zones: BridgeGroup[]
  devices: Device[]
  lights: BridgeLightRef[]
  value: SceneTargetSelection
  onChange: (next: SceneTargetSelection) => void
  matchedRuleDescriptionsByGroupId?: Map<string, Map<string, string>>
  overrideExistsByGroupId?: Record<string, boolean>
  onOverrideBadgeClick?: (groupId: string) => void
  onClearOverride?: (groupId: string) => void
}

export function SceneTargetPicker({
  rooms,
  zones,
  devices,
  lights,
  value,
  onChange,
  matchedRuleDescriptionsByGroupId,
  overrideExistsByGroupId,
  onOverrideBadgeClick,
  onClearOverride,
}: SceneTargetPickerProps) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set())

  const toggleExpanded = (id: string) =>
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const members = (id: string, rtype: 'room' | 'zone'): { id: string; name: string }[] =>
    resolveGroupLightIds({ id, rtype }, rooms, zones, devices).map((lightId) => {
      const light = lights.find((l) => l.id === lightId)
      return { id: lightId, name: light?.metadata?.name ?? lightId }
    })

  const allRoomIds = rooms.map((r) => r.id)
  const allRoomsSelected = value.type === 'room' && allRoomIds.length > 0 && allRoomIds.every((id) => value.ids.includes(id))

  const toggleAllRooms = (checked: boolean) => onChange(checked ? { type: 'room', ids: allRoomIds } : { type: 'room', ids: [] })

  const toggleGroup = (groupType: 'room' | 'zone', id: string, checked: boolean) => {
    if (checked) setExpandedIds((prev) => new Set(prev).add(id))
    if (value.type !== groupType) {
      onChange({ type: groupType, ids: checked ? [id] : [] })
      return
    }
    onChange({ type: groupType, ids: checked ? [...value.ids, id] : value.ids.filter((existing) => existing !== id) })
  }

  const renderGroupRow = (group: BridgeGroup, groupType: 'room' | 'zone') => {
    const expanded = expandedIds.has(group.id)
    const checked = value.type === groupType && value.ids.includes(group.id)
    const memberList = expanded ? members(group.id, groupType) : []
    const matchesByLightId = matchedRuleDescriptionsByGroupId?.get(group.id)
    const name = group.metadata?.name ?? group.id
    const hasOverride = checked && Boolean(overrideExistsByGroupId?.[group.id])
    return (
      <div key={group.id} className="switch-target-room">
        <div className="switch-target-room-header">
          <button
            type="button"
            className="switch-target-room-chevron"
            aria-expanded={expanded}
            aria-label={expanded ? `Collapse ${name}` : `Expand ${name}`}
            onClick={() => toggleExpanded(group.id)}
          >
            {expanded ? '▾' : '▸'}
          </button>
          <label className="checkbox-row">
            <input type="checkbox" checked={checked} onChange={(e) => toggleGroup(groupType, group.id, e.target.checked)} />
            {name}
          </label>
          {hasOverride && (
            <span className="scene-override-badge">
              <button type="button" onClick={() => onOverrideBadgeClick?.(group.id)}>
                Override
              </button>
              <button type="button" aria-label={`Clear override for ${name}`} onClick={() => onClearOverride?.(group.id)}>
                ✕
              </button>
            </span>
          )}
        </div>
        {expanded && (
          <div className="switch-target-room-lights">
            {memberList.length === 0 ? (
              <span className="field-hint">No lights.</span>
            ) : (
              memberList.map((member) => (
                <span key={member.id}>
                  {member.name}
                  {matchesByLightId?.get(member.id) && <em> — {matchesByLightId.get(member.id)}</em>}
                </span>
              ))
            )}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="field">
      {rooms.length > 0 && (
        <label className="checkbox-row">
          <input type="checkbox" checked={allRoomsSelected} onChange={(e) => toggleAllRooms(e.target.checked)} />
          All rooms
        </label>
      )}
      {rooms.map((room) => renderGroupRow(room, 'room'))}

      {zones.length > 0 && <p className="switch-target-section-label">Zones</p>}
      {zones.map((zone) => renderGroupRow(zone, 'zone'))}
    </div>
  )
}
