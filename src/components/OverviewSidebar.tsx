import type { ReactNode } from 'react'
import type { Room } from '../api/hueRooms'
import type { Fixture } from '../api/hueFixtures'
import type { RoomDevice, V2GroupedLight } from '../lib/overviewTypes'
import type { SceneFamily } from '../api/hueSceneFamilies'
import type { HeyHueScene } from '../api/hueHeyHueScenes'
import type { UnitSystem } from '../lib/storage'
import { formatArea, formatLength, inputValueToMetersString, lengthUnitLabel, metersStringToInputValue } from '../lib/units'
import { polygonSelfIntersects, roomAreaM2 } from '../lib/overviewRoomGeometry'
import { AddMenu } from './AddMenu'
import { DeviceNameBadge } from './DeviceNameBadge'
import { PowerSwitch } from './PowerSwitch'
import { RoomBrightnessSlider } from './RoomBrightnessSlider'

interface OverviewSidebarProps {
  bridgeRoomsReady: boolean
  currentBridgeId: string | null | undefined
  selected: Room | null
  onAddRoom: () => void
  onAddFloor: () => void
  onAddFixture: (roomId: string) => void

  shapeEditRoomId: string | null
  isShapeEditingSelected: boolean
  onExitShapeEdit: () => void
  editModeArmed: boolean
  setEditModeArmed: (armed: boolean) => void
  onEnterShapeEdit: (room: Room) => void
  onClearSelection: () => void
  onRequestRemove: () => void
  saving: boolean
  shapeEditVertices: { x: number; y: number }[] | null

  unitSystem: UnitSystem

  selectedGroupedLightId: string | null | undefined
  selectedGroupedLight: V2GroupedLight | undefined
  onToggleGroupedLightPower: (groupedLightId: string, on: boolean) => Promise<void>
  onSetGroupedLightBrightness: (groupedLightId: string, brightness: number) => Promise<void>

  editingName: boolean
  setEditingName: (editing: boolean) => void
  editName: string
  setEditName: (name: string) => void
  validEdit: boolean
  onSave: () => void

  editingDimensions: boolean
  setEditingDimensions: (editing: boolean) => void
  dimensionsRowRef: React.RefObject<HTMLDivElement | null>
  editLength: string
  setEditLength: (value: string) => void
  editWidth: string
  setEditWidth: (value: string) => void
  editHeight: string
  setEditHeight: (value: string) => void
  onDimensionBlur: () => void
  onDimensionKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void
  dirty: boolean

  bridgeRoomPickerOptions: { id: string; name: string }[]
  onChangeBridgeRoom: (newBridgeRoomId: string | null) => void

  selectedRoomDevices: RoomDevice[]
  sortedSceneFamilies: SceneFamily[]
  sortedHeyHueScenes: HeyHueScene[]
  onOpenScenePicker: (bridgeRoomId: string) => void
  selectedSceneDisplayName: string | null
  selectedScenePausable: boolean
  onPauseScene: () => void

  positions: Record<string, { x: number; y: number }>
  fixtures: Fixture[]
  onEditFixture: (fixtureId: string) => void
  onToggleDevicePower: (lightId: string, on: boolean) => Promise<void>
  renderDeviceRow: (device: RoomDevice) => ReactNode
}

export function OverviewSidebar({
  bridgeRoomsReady,
  currentBridgeId,
  selected,
  onAddRoom,
  onAddFloor,
  onAddFixture,
  shapeEditRoomId,
  isShapeEditingSelected,
  onExitShapeEdit,
  editModeArmed,
  setEditModeArmed,
  onEnterShapeEdit,
  onClearSelection,
  onRequestRemove,
  saving,
  shapeEditVertices,
  unitSystem,
  selectedGroupedLightId,
  selectedGroupedLight,
  onToggleGroupedLightPower,
  onSetGroupedLightBrightness,
  editingName,
  setEditingName,
  editName,
  setEditName,
  validEdit,
  onSave,
  editingDimensions,
  setEditingDimensions,
  dimensionsRowRef,
  editLength,
  setEditLength,
  editWidth,
  setEditWidth,
  editHeight,
  setEditHeight,
  onDimensionBlur,
  onDimensionKeyDown,
  dirty,
  bridgeRoomPickerOptions,
  onChangeBridgeRoom,
  selectedRoomDevices,
  sortedSceneFamilies,
  sortedHeyHueScenes,
  onOpenScenePicker,
  selectedSceneDisplayName,
  selectedScenePausable,
  onPauseScene,
  positions,
  fixtures,
  onEditFixture,
  onToggleDevicePower,
  renderDeviceRow,
}: OverviewSidebarProps) {
  return (
    <aside className="layout-sidebar">
      <div className="layout-sidebar-top-actions">
        <AddMenu
          bridgeRoomsReady={bridgeRoomsReady}
          currentBridgeId={currentBridgeId}
          selectedRoomId={selected?.id ?? null}
          onAddRoom={onAddRoom}
          onAddFloor={onAddFloor}
          onAddFixture={onAddFixture}
        />
        <button
          type="button"
          className={shapeEditRoomId ? 'active' : undefined}
          aria-pressed={shapeEditRoomId !== null}
          onClick={() => {
            if (isShapeEditingSelected) {
              onExitShapeEdit()
            } else if (selected) {
              setEditModeArmed(true)
              onEnterShapeEdit(selected)
            } else if (editModeArmed) {
              setEditModeArmed(false)
              onClearSelection()
              onExitShapeEdit()
            } else {
              setEditModeArmed(true)
            }
          }}
        >
          {selected ? 'Shape' : 'Edit'}
        </button>
        {selected && (
          <button type="button" className="button-danger" onClick={onRequestRemove} disabled={saving}>
            Remove
          </button>
        )}
      </div>

      <hr className="layout-sidebar-divider" />

      {selected && isShapeEditingSelected ? (
        <>
          <h3 className="layout-room-name-headline layout-room-name-static">
            <span className="layout-room-name-text">{selected.name}</span>
          </h3>
          <p className="layout-room-dims">
            {formatArea(roomAreaM2(selected), unitSystem)}
            {' · '}
            {selected.heightM !== null ? `${formatLength(selected.heightM, unitSystem)} height` : 'Please enter height'}
          </p>
          <div className="layout-shape-edit">
            <p className="field-hint">
              Drag a corner to reshape, or drag a wall itself to slide the whole thing -- both
              snap to this room's own other points by default (hold Alt to move freely), hold
              Shift on a corner to constrain the angle to 45°. Drag a "+" on an edge to add a
              point, double-click (or its own × badge) to remove it. Every change saves on its
              own as you make it -- "Done" just closes this view.
            </p>
            {shapeEditVertices && polygonSelfIntersects(shapeEditVertices) && (
              <p role="alert">This shape crosses itself -- fix that before it'll save.</p>
            )}
            <div className="layout-sidebar-actions">
              <button type="button" onClick={onExitShapeEdit} disabled={saving}>
                {saving ? 'Saving…' : 'Done'}
              </button>
            </div>
          </div>
        </>
      ) : selected ? (
        <>
          <div className="layout-room-name-row">
            {selectedGroupedLightId && (
              <PowerSwitch on={Boolean(selectedGroupedLight?.on?.on)} onToggle={(next) => onToggleGroupedLightPower(selectedGroupedLightId, next)} />
            )}

            {editingName ? (
              <input
                type="text"
                className="layout-room-name-input"
                name="overview-room-name"
                value={editName}
                autoFocus
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setEditName(e.target.value)}
                onBlur={() => setEditingName(false)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    if (validEdit) onSave()
                    setEditingName(false)
                  } else if (e.key === 'Escape') {
                    setEditName(selected.name)
                    setEditingName(false)
                  }
                }}
              />
            ) : (
              <h3
                className="layout-room-name-headline"
                role="button"
                tabIndex={0}
                onClick={() => setEditingName(true)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    setEditingName(true)
                  }
                }}
                title="Click to rename"
              >
                <span className="layout-room-name-text">{editName}</span>
                <span className="layout-room-name-edit-hint" aria-hidden="true">
                  ✎
                </span>
              </h3>
            )}
          </div>

          {selectedGroupedLightId && (
            <RoomBrightnessSlider
              brightness={selectedGroupedLight?.dimming?.brightness ?? null}
              onSetBrightness={(brightness) => onSetGroupedLightBrightness(selectedGroupedLightId, brightness)}
            />
          )}

          {editingDimensions ? (
            <div className="dimensions-row" ref={dimensionsRowRef}>
              {selected.vertices ? (
                <input
                  type="number"
                  name="room-height"
                  min="0.1"
                  step="0.01"
                  placeholder="h"
                  aria-label={`Height (${lengthUnitLabel(unitSystem)}, optional)`}
                  value={metersStringToInputValue(editHeight, unitSystem)}
                  autoFocus
                  onChange={(e) => setEditHeight(inputValueToMetersString(e.target.value, unitSystem))}
                  onFocus={(e) => e.target.select()}
                  onBlur={onDimensionBlur}
                  onKeyDown={onDimensionKeyDown}
                />
              ) : (
                <>
                  <input
                    type="number"
                    name="room-length"
                    min="0.1"
                    step="0.01"
                    placeholder="l"
                    aria-label={`Length (${lengthUnitLabel(unitSystem)})`}
                    value={metersStringToInputValue(editLength, unitSystem)}
                    autoFocus
                    onChange={(e) => setEditLength(inputValueToMetersString(e.target.value, unitSystem))}
                    onFocus={(e) => e.target.select()}
                    onBlur={onDimensionBlur}
                    onKeyDown={onDimensionKeyDown}
                  />
                  <input
                    type="number"
                    name="room-width"
                    min="0.1"
                    step="0.01"
                    placeholder="w"
                    aria-label={`Width (${lengthUnitLabel(unitSystem)})`}
                    value={metersStringToInputValue(editWidth, unitSystem)}
                    onChange={(e) => setEditWidth(inputValueToMetersString(e.target.value, unitSystem))}
                    onFocus={(e) => e.target.select()}
                    onBlur={onDimensionBlur}
                    onKeyDown={onDimensionKeyDown}
                  />
                  <input
                    type="number"
                    name="room-height"
                    min="0.1"
                    step="0.01"
                    placeholder="h"
                    aria-label={`Height (${lengthUnitLabel(unitSystem)}, optional)`}
                    value={metersStringToInputValue(editHeight, unitSystem)}
                    onChange={(e) => setEditHeight(inputValueToMetersString(e.target.value, unitSystem))}
                    onFocus={(e) => e.target.select()}
                    onBlur={onDimensionBlur}
                    onKeyDown={onDimensionKeyDown}
                  />
                </>
              )}
            </div>
          ) : (
            <p
              className="layout-room-dims"
              role="button"
              tabIndex={0}
              onClick={() => setEditingDimensions(true)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  setEditingDimensions(true)
                }
              }}
              title="Click to edit dimensions"
            >
              {formatArea(roomAreaM2(selected), unitSystem)}
              {' · '}
              {selected.heightM !== null ? `${formatLength(selected.heightM, unitSystem)} height` : 'Please enter height'}
              <span className="layout-room-name-edit-hint" aria-hidden="true">
                ✎
              </span>
            </p>
          )}
          {dirty && (
            <div className="layout-sidebar-actions">
              <button type="button" onClick={onSave} disabled={saving || !validEdit}>
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          )}

          <label className="field field-inline">
            <span>Bridge room</span>
            <select
              name="room-bridge-link"
              value={selected.bridgeRoomId ?? ''}
              disabled={saving}
              onChange={(e) => onChangeBridgeRoom(e.target.value || null)}
            >
              <option value="">None</option>
              {selected.bridgeRoomId && !bridgeRoomPickerOptions.some((r) => r.id === selected.bridgeRoomId) && (
                <option value={selected.bridgeRoomId} disabled>
                  ⚠ no longer on the bridge
                </option>
              )}
              {bridgeRoomPickerOptions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>

          {selected.bridgeRoomId && selectedRoomDevices.some((d) => d.category === 'lights') && (
            <label className="field field-inline">
              <span>Scene</span>
              <div className="dialog-actions">
                <button
                  type="button"
                  disabled={sortedSceneFamilies.length === 0 && sortedHeyHueScenes.length === 0}
                  onClick={() => selected.bridgeRoomId && onOpenScenePicker(selected.bridgeRoomId)}
                >
                  {selectedSceneDisplayName ?? 'Choose a scene…'}
                </button>
                {selectedScenePausable && (
                  <button type="button" className="icon-button" aria-label="Pause scene" title="Pause" onClick={onPauseScene}>
                    ⏸
                  </button>
                )}
              </div>
            </label>
          )}

          {selected.bridgeRoomId && (
            <>
              <hr className="layout-sidebar-divider" />
              <h4>Devices</h4>
              {selectedRoomDevices.length === 0 ? (
                <p className="field-hint">This room has no devices yet.</p>
              ) : (
                <>
                  {selectedRoomDevices.some((d) => !positions[d.id]) && (
                    <p className="field-hint">Drag a device onto the canvas to place it.</p>
                  )}
                  <ul className="room-device-list">
                    {fixtures
                      .filter((f) => f.roomId === selected.id)
                      .map((fixture) => {
                        const members = selectedRoomDevices.filter((d) => fixture.memberDeviceIds.includes(d.id))
                        if (members.length === 0) return null
                        const memberLightIds = members.map((d) => d.lightId).filter((id): id is string => Boolean(id))
                        const fixtureOn = memberLightIds.length > 0 && members.some((d) => d.on)
                        return (
                          <li key={fixture.id} className="room-fixture-group">
                            <div className="room-fixture-group-header">
                              <button
                                type="button"
                                className="room-fixture-group-name"
                                title="Edit fixture"
                                onClick={() => onEditFixture(fixture.id)}
                              >
                                <DeviceNameBadge name={fixture.name} color="#ffffff" textColor="#000000" glyph="" />
                              </button>
                              {memberLightIds.length > 0 && (
                                <PowerSwitch
                                  on={fixtureOn}
                                  onToggle={(next) => Promise.all(memberLightIds.map((lightId) => onToggleDevicePower(lightId, next))).then(() => undefined)}
                                />
                              )}
                            </div>
                            <ul className="room-device-list room-fixture-group-members">{members.map(renderDeviceRow)}</ul>
                          </li>
                        )
                      })}
                    {selectedRoomDevices
                      .filter((device) => !fixtures.some((f) => f.roomId === selected.id && f.memberDeviceIds.includes(device.id)))
                      .map(renderDeviceRow)}
                  </ul>
                </>
              )}
            </>
          )}
        </>
      ) : (
        <p className="field-hint">
          Click a room on the canvas to rename or resize it, move it around, link it to a bridge room, and place
          and control its devices.
        </p>
      )}
    </aside>
  )
}
