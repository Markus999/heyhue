import { useState } from 'react'
import {
  hasKnownPosition,
  MAX_ENTERTAINMENT_LIGHTS,
  type LightPlacementData,
  type MemberOption,
} from '../lib/entertainmentPlacement'

export type SegmentMode = 'none' | 'streaming' | 'rest'

export function LightPositionPicker({
  options,
  placementData,
  selectedLightIds,
  splitLightIds,
  restGradientLightIds,
  onToggle,
  onSetSegmentMode,
  onRequestPositioning,
}: {
  options: MemberOption[]
  placementData: LightPlacementData
  selectedLightIds: string[]
  splitLightIds: Set<string>
  restGradientLightIds?: Set<string>
  onToggle: (lightId: string) => void
  onSetSegmentMode: (lightId: string, mode: SegmentMode) => void
  onRequestPositioning?: (lightId: string) => void
}) {
  const [expandedRoomIds, setExpandedRoomIds] = useState<Set<string>>(new Set())
  if (options.length === 0) return <p>No lights available.</p>

  const atCap = selectedLightIds.length >= MAX_ENTERTAINMENT_LIGHTS

  const roomIdByLightId = new Map<string, string>()
  for (const light of options) {
    const deviceId = placementData.deviceIdByLightId.get(light.id)
    const room = deviceId ? placementData.rooms.find((r) => r.children?.some((c) => c.rtype === 'device' && c.rid === deviceId)) : undefined
    if (room) roomIdByLightId.set(light.id, room.id)
  }
  const lightsByRoomId = new Map<string, MemberOption[]>()
  const ungrouped: MemberOption[] = []
  for (const light of options) {
    const roomId = roomIdByLightId.get(light.id)
    if (!roomId) {
      ungrouped.push(light)
      continue
    }
    const bucket = lightsByRoomId.get(roomId)
    if (bucket) bucket.push(light)
    else lightsByRoomId.set(roomId, [light])
  }

  const toggleRoomExpanded = (roomId: string) => {
    setExpandedRoomIds((prev) => {
      const next = new Set(prev)
      if (next.has(roomId)) next.delete(roomId)
      else next.add(roomId)
      return next
    })
  }

  const toggleRoomLights = (roomLights: MemberOption[], checked: boolean) => {
    for (const light of roomLights) {
      const alreadyChecked = selectedLightIds.includes(light.id)
      if (checked !== alreadyChecked) onToggle(light.id)
    }
  }

  const renderLightRow = (light: MemberOption) => {
    const checked = selectedLightIds.includes(light.id)
    const positioned = hasKnownPosition(light.id, placementData)
    const segmentCount = placementData.entertainmentSegmentCountByLightId.get(light.id) ?? 1
    const mode: SegmentMode = splitLightIds.has(light.id) ? 'streaming' : restGradientLightIds?.has(light.id) ? 'rest' : 'none'
    return (
      <div key={light.id} className="entertainment-position-row">
        <label className="checkbox-row">
          <input
            type="checkbox"
            name={`entertainment-light-${light.id}`}
            checked={checked}
            disabled={atCap && !checked}
            onChange={() => onToggle(light.id)}
          />
          {light.name}
        </label>
        {checked && segmentCount > 1 && (restGradientLightIds ? (
          <div className="entertainment-position-segment-mode" role="radiogroup" aria-label={`${light.name} segmentation`}>
            {(
              [
                ['none', 'No segmentation'],
                ['streaming', 'Via Streaming API (2 zones)'],
                ['rest', 'Via REST gradient (up to 5 zones)'],
              ] as [SegmentMode, string][]
            ).map(([value, label]) => (
              <label key={value} className="checkbox-row entertainment-position-split">
                <input
                  type="radio"
                  name={`entertainment-light-segmode-${light.id}`}
                  checked={mode === value}
                  onChange={() => onSetSegmentMode(light.id, value)}
                />
                {label}
              </label>
            ))}
          </div>
        ) : (
          <label className="checkbox-row entertainment-position-split">
            <input
              type="checkbox"
              name={`entertainment-light-split-${light.id}`}
              checked={splitLightIds.has(light.id)}
              onChange={() => onSetSegmentMode(light.id, mode === 'streaming' ? 'none' : 'streaming')}
            />
            Split into 2 zones
          </label>
        ))}
        {!positioned && onRequestPositioning && (
          <button
            type="button"
            className="icon-button entertainment-position-warning"
            title="needs positioning"
            aria-label={`${light.name} needs positioning`}
            onClick={() => onRequestPositioning(light.id)}
          >
            ⚠️
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="entertainment-position-list">
      <p className={selectedLightIds.length > MAX_ENTERTAINMENT_LIGHTS ? 'entry-notice' : 'field-hint'}>
        {selectedLightIds.length} / {MAX_ENTERTAINMENT_LIGHTS} lights -- that's the bridge's own hard cap per entertainment area,
        not a HeyHue limit.
        {selectedLightIds.length > MAX_ENTERTAINMENT_LIGHTS && ' Unselect some lights, otherwise this selection is not saved.'}
      </p>
      {placementData.rooms.map((room) => {
        const roomLights = lightsByRoomId.get(room.id)
        if (!roomLights || roomLights.length === 0) return null
        const expanded = expandedRoomIds.has(room.id)
        const selectedCount = roomLights.filter((l) => selectedLightIds.includes(l.id)).length
        const roomChecked = selectedCount === roomLights.length
        const roomPartiallyPicked = selectedCount > 0 && !roomChecked
        return (
          <div key={room.id} className="switch-target-room">
            <div className="switch-target-room-header">
              <button
                type="button"
                className="switch-target-room-chevron"
                aria-expanded={expanded}
                aria-label={expanded ? `Collapse ${room.metadata?.name ?? room.id}` : `Expand ${room.metadata?.name ?? room.id}`}
                onClick={() => toggleRoomExpanded(room.id)}
              >
                {expanded ? '▾' : '▸'}
              </button>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={roomChecked}
                  disabled={atCap && !roomChecked}
                  ref={(el) => {
                    if (el) el.indeterminate = roomPartiallyPicked
                  }}
                  onChange={(e) => toggleRoomLights(roomLights, e.target.checked)}
                />
                {room.metadata?.name ?? room.id}
              </label>
            </div>
            {expanded && <div className="switch-target-room-lights">{roomLights.map(renderLightRow)}</div>}
          </div>
        )
      })}
      {ungrouped.map(renderLightRow)}
    </div>
  )
}
