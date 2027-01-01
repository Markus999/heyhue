import { createContext, useContext, type DragEvent, type PointerEvent, type RefObject } from 'react'
import type { Room } from '../api/hueRooms'
import type { Fixture } from '../api/hueFixtures'
import type { SceneFamily } from '../api/hueSceneFamilies'
import type { HeyHueScene } from '../api/hueHeyHueScenes'
import type { RoomDevice } from '../lib/overviewTypes'
import type { DeviceCategory } from '../lib/deviceCategory'
import type { RoomBackgroundMode, UnitSystem } from '../lib/storage'

export interface OverviewHoverToolboxValue {
  device: RoomDevice
  room: Room
  left: number
  top: number
}

export interface OverviewActionsValue {
  toggleFixtureDraftDevice: (roomId: string, deviceId: string) => void
  openDeviceEditor: (device: RoomDevice, room: Room) => void
  setDragging: (v: { deviceId: string; fromBridgeRoomId: string } | null) => void
  setDragOverRoomId: (id: string | null) => void
  setHoverToolbox: (v: OverviewHoverToolboxValue | null) => void
  cancelHoverToolboxClose: () => void
  scheduleHoverToolboxClose: (deviceId: string) => void
  handleHeightDragPointerDown: (deviceId: string, room: Room, e: PointerEvent<HTMLDivElement>) => void
  handleHeightDragPointerMove: (e: PointerEvent<HTMLDivElement>) => void
  handleHeightDragPointerFinish: (e: PointerEvent<HTMLDivElement>) => void
  handleFixturePointerDown: (fixture: Fixture, e: PointerEvent<HTMLDivElement>) => void
  handleFixturePointerMove: (e: PointerEvent<HTMLDivElement>) => void
  handleFixturePointerFinish: (e: PointerEvent<HTMLDivElement>) => void
  handleConfirmFixtureDraft: () => Promise<void>
  handleWallPointerDown: (aIndex: number, bIndex: number, e: PointerEvent<HTMLDivElement>) => void
  handleWallPointerMove: (e: PointerEvent<HTMLDivElement>) => void
  handleWallPointerFinish: (e: PointerEvent<HTMLDivElement>) => void
  handleAddShapeVertex: (afterIndex: number) => void
  handleVertexPointerDown: (index: number, e: PointerEvent<HTMLSpanElement>) => void
  handleVertexPointerMove: (e: PointerEvent<HTMLSpanElement>) => void
  handleVertexPointerFinish: (e: PointerEvent<HTMLSpanElement>) => void
  handleDeleteShapeVertex: (index: number) => void
  canvasDragGhostRef: RefObject<HTMLSpanElement | null>
  toggleSelectRoom: (room: Room) => void
  handleRoomPointerDown: (room: Room, storedPos: { x: number; y: number }, e: PointerEvent<HTMLDivElement>) => void
  handleRoomPointerMove: (e: PointerEvent<HTMLDivElement>) => void
  handleRoomPointerFinish: (e: PointerEvent<HTMLDivElement>) => void
  handleDrop: (room: Room, e: DragEvent<HTMLDivElement>) => Promise<void>
  handleTogglePower: (room: Room, on: boolean) => Promise<void>
  setScenePickerBridgeRoomId: (bridgeRoomId: string | null) => void
  shapeEditRoomRef: RefObject<HTMLDivElement | null>
  suppressRoomClickRef: RefObject<boolean>
}

const OverviewActionsContext = createContext<OverviewActionsValue | null>(null)
export const OverviewActionsProvider = OverviewActionsContext.Provider

export function useOverviewActions(): OverviewActionsValue {
  const value = useContext(OverviewActionsContext)
  if (!value) throw new Error('useOverviewActions() called outside OverviewActionsProvider')
  return value
}

export interface OverviewDisplayValue {
  view3D: boolean
  stageRotated: boolean
  wallsRisen: boolean
  isDesktop: boolean
  unitSystem: UnitSystem
  hideFixtures: boolean
  unreachableBlinkDelayMs: (deviceId: string) => number
  hiddenCategories: Set<DeviceCategory>
  hideWalls: boolean
  hideRoomNames: boolean
  hideTemperature: boolean
  musicAreaLightIds: Set<string>
  roomBackgroundMode: RoomBackgroundMode
  sortedSceneFamilies: SceneFamily[]
  sortedHeyHueScenes: HeyHueScene[]
}

const OverviewDisplayContext = createContext<OverviewDisplayValue | null>(null)
export const OverviewDisplayProvider = OverviewDisplayContext.Provider

export function useOverviewDisplay(): OverviewDisplayValue {
  const value = useContext(OverviewDisplayContext)
  if (!value) throw new Error('useOverviewDisplay() called outside OverviewDisplayProvider')
  return value
}

export interface OverviewInteractionValue {
  heightDragDeviceId: string | null
  fixtureDraftRoomId: string | null
  fixtureDraftDeviceIds: Set<string>
  movingDeviceId: string | null
  dragging: { deviceId: string; fromBridgeRoomId: string } | null
  fixtures: Fixture[]
  dragOverRoomId: string | null
  selectedId: string | null
  editMode: boolean
}

const OverviewInteractionContext = createContext<OverviewInteractionValue | null>(null)
export const OverviewInteractionProvider = OverviewInteractionContext.Provider

export function useOverviewInteraction(): OverviewInteractionValue {
  const value = useContext(OverviewInteractionContext)
  if (!value) throw new Error('useOverviewInteraction() called outside OverviewInteractionProvider')
  return value
}
