import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent,
} from 'react'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { useOverviewBridgeData } from '../hooks/useOverviewBridgeData'
import { useOverviewLightControls } from '../hooks/useOverviewLightControls'
import { useOverviewDevicePositions } from '../hooks/useOverviewDevicePositions'
import { useDeviceHoverToolbox } from '../hooks/useDeviceHoverToolbox'
import { useOverviewShapeEditor } from '../hooks/useOverviewShapeEditor'
import { useOverviewRoomDrag } from '../hooks/useOverviewRoomDrag'
import { useOverviewHeightDrag } from '../hooks/useOverviewHeightDrag'
import { useOverviewRoomScenes } from '../hooks/useOverviewRoomScenes'
import { useOverviewFloorsAndRooms } from '../hooks/useOverviewFloorsAndRooms'
import { useOverviewFixtures } from '../hooks/useOverviewFixtures'
import { useOverviewDevicePlacement } from '../hooks/useOverviewDevicePlacement'
import { useOverviewViewOptionsPrefs } from '../hooks/useOverviewViewOptionsPrefs'
import { useUnreachableBlinkDelay } from '../hooks/useUnreachableBlinkDelay'
import { OverviewRulers } from './OverviewRulers'
import { GlobalPowerControl } from './GlobalPowerControl'
import { RotateGizmo } from './RotateGizmo'
import { FloorSwitcher } from './FloorSwitcher'
import { CanvasBanners } from './CanvasBanners'
import { CanvasToolbar } from './CanvasToolbar'
import { DeviceHoverToolbox } from './DeviceHoverToolbox'
import { OverviewSidebar } from './OverviewSidebar'
import { OverviewRoomOutline } from './OverviewRoomOutline'
import { OverviewRoom } from './OverviewRoom'
import { useStableActions } from '../hooks/useStableActions'
import {
  OverviewActionsProvider,
  type OverviewActionsValue,
  OverviewDisplayProvider,
  type OverviewDisplayValue,
  OverviewInteractionProvider,
  type OverviewInteractionValue,
} from './overviewContexts'
import { getFloorPositionBasis, listFloors, setFloorPositionBasis } from '../api/hueFloors'
import {
  createRoom,
  deleteRoom,
  listRooms,
  updateRoom,
  updateRoomBridgeLink,
  updateRoomPosition,
  type Room,
} from '../api/hueRooms'
import { DEVICE_CATEGORIES } from '../lib/deviceCategory'
import { deleteBridgeRoom, getV2Resource, type BridgeSource } from '../lib/bridgeSource'
import { SceneOverlayPicker } from './ScenePicker'
import type { StreamEntry } from '../hooks/useEventStream'
import {
  loadOverviewView3D,
  loadOverviewViewSpin,
  loadOverviewViewTilt,
  loadRoomBackgroundMode,
  loadUnitSystem,
  saveOverviewView3D,
  saveOverviewViewSpin,
  saveOverviewViewTilt,
} from '../lib/storage'
import { AddRoomDialog, type AvailableRoom } from './AddRoomDialog'
import { AddFloorDialog } from './AddFloorDialog'
import { DeviceRoomEditDialog } from './DeviceRoomEditDialog'
import { LightEditDialog } from './LightEditDialog'
import { SwitchEditDialog } from './SwitchEditDialog'
import { DeleteBridgeRoomDialog } from './DeleteBridgeRoomDialog'
import { DeviceNameBadge } from './DeviceNameBadge'
import { RemoveRoomDialog } from './RemoveRoomDialog'
import { FixtureEditDialog } from './FixtureEditDialog'
import { ViewOptionsDialog } from './ViewOptionsDialog'
import { FixtureShapeDialog } from './FixtureShapeDialog'
import { PowerSwitch } from './PowerSwitch'
import { RefreshSpinner } from './RefreshSpinner'
import {
  BASE_PX_PER_METER,
  clampZoom,
  DEFAULT_ISO_SPIN_DEG,
  DEFAULT_ISO_TILT_DEG,
  DRAG_START_THRESHOLD_PX,
  ISO_TILT_MAX_DEG,
  ISO_TILT_MIN_DEG,
  rawPixelToFraction,
  toRawFloorPoint,
  ZOOM_STEP,
} from '../lib/overviewCoords'
import { CATEGORY_GLYPHS, deviceIconBackground, deviceIconShapeClass, deviceSwatchColor } from '../lib/overviewDeviceVisuals'
import { computeFitViewForMode, computeRoomsBoundingBox } from '../lib/overviewFitView'
import { computeRulerTicks, RULER_THICKNESS_PX } from '../lib/overviewRuler'
import type { RoomDevice } from '../lib/overviewTypes'

const WALL_RETRACT_MS = 500

const BLINK_MS = 2000

interface OverviewViewProps {
  source: BridgeSource
  streamEntries: StreamEntry[]
  focusRequest?: { bridgeRoomId: string | null; deviceId: string; nonce: number } | null
  onFocusHandled?: () => void
}

export function OverviewView({
  source,
  streamEntries,
  focusRequest,
  onFocusHandled,
}: OverviewViewProps) {
  const [error, setError] = useState<string | null>(null)
  const {
    bridgeRooms,
    devices,
    lights,
    setLights,
    setGroupedLights,
    scenes,
    setScenes,
    sceneFamilies,
    setSceneFamilies,
    setDevices,
    setMotionSensors,
    setTemperatures,
    setLightLevelSensors,
    setContactSensors,
    currentBridgeId,
    loading,
    musicAreaLightIds,
    refetchBridgeRooms,
    refreshLightsAndGroupedLights,
    devicesByBridgeRoomId,
    roomAverageColorByBridgeRoomId,
    temperatureByBridgeRoomId,
    groupedLightIdByBridgeRoomId,
    groupedLightById,
    lightIdsByGroupedLightId,
    globalGroupedLightId,
    globalIsOn,
  } = useOverviewBridgeData(source, streamEntries, setError)
  const {
    handleToggleGroupedLightPower,
    handleToggleDevicePower,
    handleToggleDeviceSensor,
    handleSetDeviceBrightness,
    handleSetDeviceColor,
    handleSetDeviceColorTemp,
    handleSetDeviceFunction,
    handleSetDevicePowerup,
    handleSetDeviceGradient,
    handleRenameDevice,
    handleSetGroupedLightBrightness,
    handleTogglePower,
    handleToggleGlobalPower,
  } = useOverviewLightControls(
    source,
    globalGroupedLightId,
    lightIdsByGroupedLightId,
    groupedLightIdByBridgeRoomId,
    setGroupedLights,
    setLights,
    setMotionSensors,
    setTemperatures,
    setLightLevelSensors,
    setContactSensors,
    setDevices,
    lights,
    () => void refreshNativeRecord(),
  )
  const { positions, setPositions, heights, setHeights } = useOverviewDevicePositions(setError)
  const [addOpen, setAddOpen] = useState(false)
  const [addFloorOpen, setAddFloorOpen] = useState(false)
  const [pendingBridgeRoomDeletion, setPendingBridgeRoomDeletion] = useState<{
    bridgeRoomId: string
    name: string
  } | null>(null)
  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false)
  const [colorPickerDeviceId, setColorPickerDeviceId] = useState<string | null>(null)
  const [switchEditDeviceId, setSwitchEditDeviceId] = useState<string | null>(null)
  const [roomEditDeviceId, setRoomEditDeviceId] = useState<string | null>(null)
  const [fixtureEditId, setFixtureEditId] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [roomBackgroundMode] = useState(loadRoomBackgroundMode)
  const [editModeArmed, setEditModeArmed] = useState(false)
  const editMode = editModeArmed || selectedId !== null
  const [blinkingDeviceId, setBlinkingDeviceId] = useState<string | null>(null)
  const blinkTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const unreachableBlinkDelayMs = useUnreachableBlinkDelay()
  const [editName, setEditName] = useState('')
  const [editingName, setEditingName] = useState(false)
  const [editingDimensions, setEditingDimensions] = useState(false)
  const dimensionsRowRef = useRef<HTMLDivElement>(null)
  const [editLength, setEditLength] = useState('')
  const [editWidth, setEditWidth] = useState('')
  const [editHeight, setEditHeight] = useState('')
  const suppressRoomClickRef = useRef(false)
  const [saving, setSaving] = useState(false)
  const [zoom, setZoom] = useState(1)
  const hasUserAdjustedViewRef = useRef(false)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [isPanning, setIsPanning] = useState(false)
  const panPointerRef = useRef<{
    pointerId: number
    startClientX: number
    startClientY: number
    startPanX: number
    startPanY: number
    started: boolean
  } | null>(null)
  const canvasRef = useRef<HTMLDivElement>(null)
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number } | null>(null)
  const [positionBasis, setPositionBasis] = useState<{ width: number; height: number } | null>(null)

  const {
    rooms,
    setRooms,
    floors,
    setFloors,
    currentFloorId,
    currentFloorNumber,
    floorNumbers,
    handleSwitchFloor,
    handleAddFloor,
  } = useOverviewFloorsAndRooms(currentBridgeId, setError, setSelectedId, hasUserAdjustedViewRef)

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- resetting for a newly-switched floor is intentional here
    setPositionBasis(null)
  }, [currentBridgeId, currentFloorNumber])

  useEffect(() => {
    if (!currentBridgeId || !canvasSize) return
    let cancelled = false
    getFloorPositionBasis(currentBridgeId, currentFloorNumber)
      .then((stored) => {
        if (cancelled) return
        if (stored) {
          setPositionBasis(stored)
        } else {
          setPositionBasis(canvasSize)
          void setFloorPositionBasis(currentBridgeId, currentFloorNumber, canvasSize.width, canvasSize.height)
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return
        console.error('Failed to load floor position basis, falling back to live canvas size', err)
        setPositionBasis(canvasSize)
      })
    return () => {
      cancelled = true
    }
  }, [currentBridgeId, currentFloorNumber, canvasSize])

  const isDesktop = useMediaQuery('(min-width: 721px)')
  const [tvMode, setTvMode] = useState(false)
  const refitPendingRef = useRef(false)
  const prevTvModeRef = useRef(tvMode)
  const [view3D, setView3D] = useState(loadOverviewView3D)
  const prevView3DRef = useRef(view3D)
  const {
    shapeEditRoomId,
    setShapeEditRoomId,
    shapeEditVertices,
    setShapeEditVertices,
    shapeEditRoomRef,
    shapeEditOverlapRoomIds,
    handleEnterShapeEdit,
    handleAddShapeVertex,
    handleDeleteShapeVertex,
    handleVertexPointerDown,
    handleVertexPointerMove,
    handleVertexPointerFinish,
    handleWallPointerDown,
    handleWallPointerMove,
    handleWallPointerFinish,
  } = useOverviewShapeEditor(
    rooms,
    setRooms,
    canvasSize,
    positionBasis,
    zoom,
    setView3D,
    selectedId,
    setEditLength,
    setEditWidth,
    setSaving,
    setError,
    suppressRoomClickRef,
  )
  const {
    viewOptionsOpen,
    setViewOptionsOpen,
    hiddenCategories,
    hideWalls,
    hideFixtures,
    hideRoomNames,
    hideTemperature,
    toggleViewOptionsCategory,
    toggleViewOptionsWalls,
    toggleViewOptionsFixtures,
    toggleViewOptionsRoomNames,
    toggleViewOptionsTemperature,
  } = useOverviewViewOptionsPrefs()
  const [unitSystem] = useState(loadUnitSystem)
  const [isoSpinDeg, setIsoSpinDeg] = useState(() => loadOverviewViewSpin(DEFAULT_ISO_SPIN_DEG))
  const [isoTiltDeg, setIsoTiltDeg] = useState(() => loadOverviewViewTilt(DEFAULT_ISO_TILT_DEG))
  const { hoverToolbox, setHoverToolbox, cancelHoverToolboxClose, scheduleHoverToolboxClose } = useDeviceHoverToolbox(
    view3D,
    zoom,
    pan,
    isoSpinDeg,
    isoTiltDeg,
  )
  const isoSpinRad = (isoSpinDeg * Math.PI) / 180
  const isoTiltRad = (isoTiltDeg * Math.PI) / 180
  const [stageRotated, setStageRotated] = useState(view3D)
  const { roomDragPos, handleRoomPointerDown, handleRoomPointerMove, handleRoomPointerFinish } = useOverviewRoomDrag(
    canvasRef,
    positionBasis,
    zoom,
    pan,
    stageRotated,
    isoSpinRad,
    isoTiltRad,
    rooms,
    setRooms,
    setError,
    suppressRoomClickRef,
  )
  const {
    fixtures,
    fixtureDraftRoomId,
    setFixtureDraftRoomId,
    fixtureDraftDeviceIds,
    setFixtureDraftDeviceIds,
    toggleFixtureDraftDevice,
    handleFixturePointerDown,
    handleFixturePointerMove,
    handleFixturePointerFinish,
    pendingFixtureShapeChoice,
    handleConfirmFixtureDraft,
    handleChooseFixtureShape,
    handleUngroupFixture,
    handleRenameFixture,
  } = useOverviewFixtures(source, rooms, positions, setPositions, canvasRef, zoom, pan, stageRotated, isoSpinRad, isoTiltRad, setError)
  const { heightDragDeviceId, setHeightDragDeviceId, handleHeightDragPointerDown, handleHeightDragPointerMove, handleHeightDragPointerFinish } =
    useOverviewHeightDrag(fixtures, heights, setHeights, zoom, isoTiltRad)
  const [viewTransitioning, setViewTransitioning] = useState(false)
  const [wallsRisen, setWallsRisen] = useState(view3D)

  useEffect(() => {
    const el = canvasRef.current
    if (!el) return
    const observer = new ResizeObserver(() => {
      setCanvasSize({ width: el.clientWidth, height: el.clientHeight })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])


  useEffect(() => {
    const el = canvasRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      hasUserAdjustedViewRef.current = true
      setZoom((z) => clampZoom(z + (e.deltaY > 0 ? -ZOOM_STEP : ZOOM_STEP)))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  useEffect(() => {
    if (!tvMode) return
    const exitTvMode = () => setTvMode(false)
    const exitOnBareClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (target.closest('button, input, select, textarea, a, [role="button"]')) return
      exitTvMode()
    }
    document.addEventListener('keydown', exitTvMode)
    document.addEventListener('click', exitOnBareClick)
    return () => {
      document.removeEventListener('keydown', exitTvMode)
      document.removeEventListener('click', exitOnBareClick)
    }
  }, [tvMode])

  useEffect(() => {
    if (hasUserAdjustedViewRef.current || !rooms || rooms.length === 0 || !canvasSize) return
    const basis = positionBasis ?? canvasSize
    const { zoom: fitZoom, pan: fitPan } = computeFitViewForMode(view3D, rooms, canvasSize, basis, isoSpinRad, isoTiltRad)
    // oxlint-disable-next-line react/set-state-in-effect -- reacting to rooms/canvasSize changing, not a value derived every render
    if (!positionBasis) setPositionBasis(basis)
    setZoom(fitZoom)
    setPan(fitPan)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- deliberately NOT reacting to isoSpinRad/isoTiltRad changing on their own (moving the rotate-gizmo shouldn't yank zoom/pan around); only used here for whatever heading/tilt happens to be current when one of the other deps actually changes
  }, [rooms, canvasSize, positionBasis, view3D])

  useEffect(() => {
    if (prevTvModeRef.current !== tvMode) refitPendingRef.current = true
    prevTvModeRef.current = tvMode
  }, [tvMode])

  useEffect(() => {
    if (!refitPendingRef.current || !rooms || rooms.length === 0 || !canvasSize || !positionBasis) return
    refitPendingRef.current = false
    const { zoom: fitZoom, pan: fitPan } = computeFitViewForMode(view3D, rooms, canvasSize, positionBasis, isoSpinRad, isoTiltRad)
    // oxlint-disable-next-line react/set-state-in-effect -- reacting to canvasSize catching up with a TV-Mode toggle, not deriving a value every render
    setZoom(fitZoom)
    setPan(fitPan)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvasSize, rooms, positionBasis, view3D])

  useEffect(() => {
    if (prevView3DRef.current === view3D) return
    prevView3DRef.current = view3D
    // oxlint-disable-next-line react/set-state-in-effect -- one-shot reaction to view3D actually flipping, not a value derived every render
    setWallsRisen(false)
    if (!view3D) return
    if (stageRotated) {
      // oxlint-disable-next-line react/set-state-in-effect -- one-shot reaction to view3D actually flipping, not a value derived every render
      setWallsRisen(true)
    } else {
      // oxlint-disable-next-line react/set-state-in-effect -- one-shot reaction to view3D actually flipping, not a value derived every render
      setStageRotated(true)
    }
    if (!rooms || rooms.length === 0 || !canvasSize || !positionBasis) return
    const { zoom: fitZoom, pan: fitPan } = computeFitViewForMode(view3D, rooms, canvasSize, positionBasis, isoSpinRad, isoTiltRad)
    // oxlint-disable-next-line react/set-state-in-effect -- one-shot reaction to view3D actually flipping, not a value derived every render
    setViewTransitioning(true)
    setZoom(fitZoom)
    setPan(fitPan)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view3D, stageRotated, rooms, canvasSize, positionBasis])

  useEffect(() => {
    if (view3D || !stageRotated) return
    const timer = setTimeout(() => {
      setStageRotated(false)
      if (!rooms || rooms.length === 0 || !canvasSize || !positionBasis) return
      const { zoom: fitZoom, pan: fitPan } = computeFitViewForMode(view3D, rooms, canvasSize, positionBasis, isoSpinRad, isoTiltRad)
      setViewTransitioning(true)
      setZoom(fitZoom)
      setPan(fitPan)
    }, WALL_RETRACT_MS)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view3D, stageRotated, rooms, canvasSize, positionBasis])

  useEffect(() => {
    if (!fixtureDraftRoomId && !heightDragDeviceId) return
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setFixtureDraftRoomId(null)
      setFixtureDraftDeviceIds(new Set())
      setHeightDragDeviceId(null)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [fixtureDraftRoomId, heightDragDeviceId, setHeightDragDeviceId, setFixtureDraftRoomId, setFixtureDraftDeviceIds])

  const [usedBridgeRoomIds, setUsedBridgeRoomIds] = useState<Set<string>>(new Set())

  const availableRooms: AvailableRoom[] = useMemo(() => {
    if (!bridgeRooms) return []
    return bridgeRooms
      .filter((r) => !usedBridgeRoomIds.has(r.id))
      .map((r) => ({ id: r.id, name: r.metadata?.name ?? r.id }))
  }, [bridgeRooms, usedBridgeRoomIds])

  const handleOpenAdd = async () => {
    if (currentBridgeId) {
      try {
        const allRooms = await listRooms(currentBridgeId)
        setUsedBridgeRoomIds(new Set(allRooms.map((r) => r.bridgeRoomId).filter((id): id is string => id !== null)))
      } catch {
      }
    }
    setAddOpen(true)
  }

  const roomsBoundingBox = useMemo(
    () => (rooms && canvasSize && positionBasis ? computeRoomsBoundingBox(rooms, canvasSize, positionBasis) : null),
    [rooms, canvasSize, positionBasis],
  )
  const horizontalRulerTicks = useMemo(
    () => (canvasSize ? computeRulerTicks(canvasSize.width, zoom, pan.x, roomsBoundingBox?.minLeft ?? 0, unitSystem) : []),
    [canvasSize, zoom, pan.x, roomsBoundingBox, unitSystem],
  )
  const verticalRulerTicks = useMemo(
    () => (canvasSize ? computeRulerTicks(canvasSize.height, zoom, pan.y, roomsBoundingBox?.minTop ?? 0, unitSystem) : []),
    [canvasSize, zoom, pan.y, roomsBoundingBox, unitSystem],
  )

  const selected = rooms?.find((r) => r.id === selectedId) ?? null
  const {
    heyHueScenes,
    scenePickerBridgeRoomId,
    setScenePickerBridgeRoomId,
    sortedSceneFamilies,
    sortedHeyHueScenes,
    selectedSceneDisplayName,
    selectedScenePausable,
    handlePauseScene,
    handleActivateSceneFamily,
    handleApplyHeyHueScene,
    releaseRoom,
    releaseAllLights,
    refreshNativeRecord,
  } = useOverviewRoomScenes(
    source,
    selected,
    rooms,
    scenes,
    setScenes,
    sceneFamilies,
    setSceneFamilies,
    bridgeRooms,
    devices,
    lights,
    refreshLightsAndGroupedLights,
    setError,
  )
  const {
    dragging,
    setDragging,
    dragOverRoomId,
    setDragOverRoomId,
    movingDeviceId,
    dragGhostRefs,
    canvasDragGhostRef,
    handleDrop,
    handlePickDeviceRoom,
    handleUnpositionDevice,
  } = useOverviewDevicePlacement(source, devices, bridgeRooms, selected, positions, setPositions, refetchBridgeRooms, setError)
  const isShapeEditingSelected = selected !== null && shapeEditRoomId === selected.id

  const bridgeRoomPickerOptions = useMemo(() => {
    if (!bridgeRooms) return []
    return bridgeRooms
      .filter((r) => !usedBridgeRoomIds.has(r.id) || r.id === selected?.bridgeRoomId)
      .map((r) => ({ id: r.id, name: r.metadata?.name ?? r.id }))
  }, [bridgeRooms, usedBridgeRoomIds, selected])

  const selectedGroupedLightId = selected?.bridgeRoomId
    ? groupedLightIdByBridgeRoomId.get(selected.bridgeRoomId)
    : undefined
  const selectedGroupedLight = selectedGroupedLightId ? groupedLightById.get(selectedGroupedLightId) : undefined

  const selectedRoomDevices = useMemo(() => {
    if (!selected?.bridgeRoomId) return []
    const devices = devicesByBridgeRoomId.get(selected.bridgeRoomId) ?? []
    return [...devices].sort(
      (a, b) => DEVICE_CATEGORIES.indexOf(a.category) - DEVICE_CATEGORIES.indexOf(b.category),
    )
  }, [selected, devicesByBridgeRoomId])

  const colorPickerDevice = selectedRoomDevices.find((d) => d.id === colorPickerDeviceId) ?? null
  const switchEditDevice = selectedRoomDevices.find((d) => d.id === switchEditDeviceId) ?? null

  const selectRoom = (room: Room) => {
    setTvMode(false)
    setSelectedId(room.id)
    setEditName(room.name)
    setEditingName(false)
    setEditingDimensions(false)
    setEditLength(String(room.lengthM))
    setEditWidth(String(room.widthM))
    setEditHeight(room.heightM !== null ? String(room.heightM) : '')
    setShapeEditRoomId(null)
    setShapeEditVertices(null)
    if (editModeArmed) handleEnterShapeEdit(room)
    if (currentBridgeId) {
      listRooms(currentBridgeId)
        .then((allRooms) =>
          setUsedBridgeRoomIds(new Set(allRooms.map((r) => r.bridgeRoomId).filter((id): id is string => id !== null))),
        )
        .catch(() => {})
    }
  }

  const openDeviceEditor = (device: RoomDevice, room: Room) => {
    selectRoom(room)
    if (device.category === 'switches') setSwitchEditDeviceId(device.id)
    else if (device.category === 'plugs' || device.category === 'sensors') setRoomEditDeviceId(device.id)
    else setColorPickerDeviceId(device.id)
  }

  const toggleSelectRoom = (room: Room) => {
    if (fixtureDraftRoomId) return
    if (room.id === selectedId) {
      setSelectedId(null)
      setShapeEditRoomId(null)
      setShapeEditVertices(null)
    } else selectRoom(room)
  }

  const handleTogglePowerWithRelease = async (room: Room, on: boolean) => {
    if (room.bridgeRoomId) await releaseRoom(room.bridgeRoomId)
    await handleTogglePower(room, on)
  }

  const handleToggleSelectedRoomPower = async (groupedLightId: string, on: boolean) => {
    if (selected?.bridgeRoomId) await releaseRoom(selected.bridgeRoomId)
    await handleToggleGroupedLightPower(groupedLightId, on)
  }

  const handleToggleGlobalPowerWithRelease = async (on: boolean) => {
    await releaseAllLights()
    await handleToggleGlobalPower(on)
  }

  const stableActions = useStableActions({
    toggleFixtureDraftDevice,
    openDeviceEditor,
    setDragging,
    setDragOverRoomId,
    setHoverToolbox,
    cancelHoverToolboxClose,
    scheduleHoverToolboxClose,
    handleHeightDragPointerDown,
    handleHeightDragPointerMove,
    handleHeightDragPointerFinish,
    handleFixturePointerDown,
    handleFixturePointerMove,
    handleFixturePointerFinish,
    handleConfirmFixtureDraft,
    handleWallPointerDown,
    handleWallPointerMove,
    handleWallPointerFinish,
    handleAddShapeVertex,
    handleVertexPointerDown,
    handleVertexPointerMove,
    handleVertexPointerFinish,
    handleDeleteShapeVertex,
    toggleSelectRoom,
    handleRoomPointerDown,
    handleRoomPointerMove,
    handleRoomPointerFinish,
    handleDrop,
    handleTogglePower: handleTogglePowerWithRelease,
    setScenePickerBridgeRoomId,
  })
  const actionsValue: OverviewActionsValue = useMemo(
    () => ({ ...stableActions, canvasDragGhostRef, shapeEditRoomRef, suppressRoomClickRef }),
    [stableActions, canvasDragGhostRef, shapeEditRoomRef, suppressRoomClickRef],
  )

  const displayValue: OverviewDisplayValue = useMemo(
    () => ({
      view3D,
      stageRotated,
      wallsRisen,
      isDesktop,
      unitSystem,
      hideFixtures,
      unreachableBlinkDelayMs,
      hiddenCategories,
      hideWalls,
      hideRoomNames,
      hideTemperature,
      musicAreaLightIds,
      roomBackgroundMode,
      sortedSceneFamilies,
      sortedHeyHueScenes,
    }),
    [
      view3D,
      stageRotated,
      wallsRisen,
      isDesktop,
      unitSystem,
      hideFixtures,
      unreachableBlinkDelayMs,
      hiddenCategories,
      hideWalls,
      hideRoomNames,
      hideTemperature,
      musicAreaLightIds,
      roomBackgroundMode,
      sortedSceneFamilies,
      sortedHeyHueScenes,
    ],
  )

  const interactionValue: OverviewInteractionValue = useMemo(
    () => ({
      heightDragDeviceId,
      fixtureDraftRoomId,
      fixtureDraftDeviceIds,
      movingDeviceId,
      dragging,
      fixtures,
      dragOverRoomId,
      selectedId,
      editMode,
    }),
    [heightDragDeviceId, fixtureDraftRoomId, fixtureDraftDeviceIds, movingDeviceId, dragging, fixtures, dragOverRoomId, selectedId, editMode],
  )

  useEffect(() => {
    if (!focusRequest) return
    const targetRoom = focusRequest.bridgeRoomId
      ? (rooms?.find((r) => r.bridgeRoomId === focusRequest.bridgeRoomId) ?? null)
      : null
    if (targetRoom) selectRoom(targetRoom)
    // oxlint-disable-next-line react/set-state-in-effect -- reacting to an external focus request, not deriving from render
    setBlinkingDeviceId(focusRequest.deviceId)
    if (blinkTimeoutRef.current) clearTimeout(blinkTimeoutRef.current)
    blinkTimeoutRef.current = setTimeout(() => setBlinkingDeviceId(null), BLINK_MS)
    onFocusHandled?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only re-run on a genuinely new request (nonce), not every time `rooms`/selectRoom/onFocusHandled happen to change identity
  }, [focusRequest?.nonce])

  useEffect(() => {
    return () => {
      if (blinkTimeoutRef.current) clearTimeout(blinkTimeoutRef.current)
    }
  }, [])

  const placeNewRoomInView = async (room: Room): Promise<Room> => {
    const canvas = canvasRef.current
    if (!canvas || !canvasSize || !positionBasis) return room
    const rect = canvas.getBoundingClientRect()
    const centerRaw = toRawFloorPoint(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
      rect,
      zoom,
      pan,
      stageRotated,
      isoSpinRad,
      isoTiltRad,
    )
    const x = rawPixelToFraction(centerRaw.x, canvasSize.width, positionBasis.width)
    const y = rawPixelToFraction(centerRaw.y, canvasSize.height, positionBasis.height)
    return updateRoomPosition(room.id, x, y)
  }

  const handleAdd = async (input: {
    bridgeRoomId: string | null
    name: string
    lengthM: number
    widthM: number
    heightM: number | null
  }) => {
    const created = await createRoom({ ...input, bridgeId: currentBridgeId ?? null, floorId: currentFloorId })
    const placed = await placeNewRoomInView(created)
    setRooms((prev) => [...(prev ?? []), placed])
    await refetchBridgeRooms()
  }

  const lengthValue = Number(editLength)
  const widthValue = Number(editWidth)
  const heightValue = editHeight.trim() === '' ? null : Number(editHeight)
  const validEdit =
    editName.trim().length > 0 && lengthValue > 0 && widthValue > 0 && (heightValue === null || heightValue > 0)
  const dirty =
    selected !== null &&
    (editName.trim() !== selected.name ||
      lengthValue !== selected.lengthM ||
      widthValue !== selected.widthM ||
      heightValue !== selected.heightM)

  const handleDimensionKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    if (validEdit && !saving) void handleSave()
  }

  const handleDimensionBlur = () => {
    setTimeout(() => {
      if (!dimensionsRowRef.current?.contains(document.activeElement)) setEditingDimensions(false)
    }, 0)
  }

  const handleSave = async () => {
    if (!selected || !validEdit) return
    setSaving(true)
    try {
      const trimmedName = editName.trim()
      if (selected.bridgeRoomId && trimmedName !== selected.name) {
        await getV2Resource(source, `room/${selected.bridgeRoomId}`, {
          method: 'PUT',
          body: { metadata: { name: trimmedName } },
        })
        await refetchBridgeRooms()
      }
      const dimensionsChanged = lengthValue !== selected.lengthM || widthValue !== selected.widthM
      const updated = await updateRoom(selected.id, {
        name: trimmedName,
        lengthM: lengthValue,
        widthM: widthValue,
        heightM: heightValue,
        ...(selected.vertices && dimensionsChanged ? { vertices: null } : {}),
      })
      setRooms((prev) => (prev ?? []).map((r) => (r.id === updated.id ? updated : r)))
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save room.')
    } finally {
      setSaving(false)
    }
  }

  const handleChangeBridgeRoom = async (newBridgeRoomId: string | null) => {
    if (!selected) return
    const previousBridgeRoomId = selected.bridgeRoomId
    setSaving(true)
    try {
      const updated = await updateRoomBridgeLink(selected.id, newBridgeRoomId)
      setRooms((prev) => (prev ?? []).map((r) => (r.id === updated.id ? updated : r)))
      setUsedBridgeRoomIds((prev) => {
        const next = new Set(prev)
        if (previousBridgeRoomId) next.delete(previousBridgeRoomId)
        if (newBridgeRoomId) next.add(newBridgeRoomId)
        return next
      })
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to change the linked bridge room.')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!selected) return
    setSaving(true)
    try {
      const deviceIds = (selected.bridgeRoomId ? devicesByBridgeRoomId.get(selected.bridgeRoomId) : undefined)?.map(
        (d) => d.id,
      )
      await deleteRoom(selected.id, deviceIds)
      setRooms((prev) => (prev ?? []).filter((r) => r.id !== selected.id))
      if (deviceIds && deviceIds.length > 0) {
        setPositions((prev) => {
          const next = { ...prev }
          for (const id of deviceIds) delete next[id]
          return next
        })
      }
      setSelectedId(null)
      setShapeEditRoomId(null)
      setShapeEditVertices(null)
      setError(null)
      if (selected.bridgeRoomId) setPendingBridgeRoomDeletion({ bridgeRoomId: selected.bridgeRoomId, name: selected.name })

      if (selected.floorId && currentBridgeId) {
        const freshFloors = await listFloors(currentBridgeId)
        setFloors(freshFloors)
        if (!freshFloors.some((f) => f.id === selected.floorId)) handleSwitchFloor(null)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete room.')
    } finally {
      setSaving(false)
    }
  }

  const renderDeviceRow = (device: RoomDevice) => {
    const lightId = device.lightId
    const isPositioned = Boolean(positions[device.id])
    const missingHeight = isPositioned && heights[device.id] === undefined
    return (
      <li
        key={device.id}
        className={`room-device-list-item${isPositioned ? ' room-device-list-item-placed' : ''}${device.id === blinkingDeviceId ? ' room-device-list-item-blink' : ''}`}
        draggable={!isPositioned}
        onDragStart={
          isPositioned
            ? undefined
            : (e) => {
                if (!selected?.bridgeRoomId) return
                setDragging({ deviceId: device.id, fromBridgeRoomId: selected.bridgeRoomId })
                e.dataTransfer.effectAllowed = 'move'
                const ghost = dragGhostRefs.current[device.id]
                if (ghost) e.dataTransfer.setDragImage(ghost, 5, 5)
              }
        }
        onDragEnd={
          isPositioned
            ? undefined
            : () => {
                setDragging(null)
                setDragOverRoomId(null)
              }
        }
      >
        {!isPositioned && (
          <span
            ref={(el) => {
              dragGhostRefs.current[device.id] = el
            }}
            className={`room-device-icon room-device-drag-ghost${deviceIconShapeClass(device)}`}
            style={{ background: deviceIconBackground(device) }}
            aria-hidden="true"
          />
        )}
        <button
          type="button"
          className="device-name-badge-button"
          disabled={!lightId && device.category !== 'switches' && device.category !== 'plugs' && device.category !== 'sensors'}
          title={
            lightId
              ? 'Set color/brightness'
              : device.category === 'switches'
                ? 'Edit switch settings'
                : device.category === 'plugs' || device.category === 'sensors'
                  ? 'Edit room assignment'
                  : undefined
          }
          onClick={() => {
            if (device.category === 'switches') setSwitchEditDeviceId(device.id)
            else if (device.category === 'plugs' || device.category === 'sensors') setRoomEditDeviceId(device.id)
            else if (lightId) setColorPickerDeviceId(device.id)
          }}
        >
          <DeviceNameBadge name={device.name} color={deviceSwatchColor(device)} textColor={device.textColor} glyph={CATEGORY_GLYPHS[device.category]} />
        </button>
        {(!isPositioned || !device.reachable || missingHeight) && (
          <span
            className="room-device-warning"
            title={[!isPositioned && 'Not placed on the canvas', !device.reachable && 'Unreachable', missingHeight && 'No height set']
              .filter(Boolean)
              .join(' · ')}
            aria-label={`${device.name} warning`}
          >
            ⚠️
          </span>
        )}
        {lightId ? (
          <PowerSwitch on={device.on ?? false} onToggle={(next) => handleToggleDevicePower(lightId, next)} />
        ) : (
          device.sensorToggleRefs && (
            <PowerSwitch on={device.sensorEnabled ?? false} onToggle={(next) => handleToggleDeviceSensor(device.sensorToggleRefs!, next)} />
          )
        )}
        <div className="room-device-hover-hint">
          {!isPositioned && <span>Drag onto canvas to place</span>}
          {lightId ? (
            <span>Click name to edit color &amp; brightness</span>
          ) : device.category === 'switches' ? (
            <span>Click name to edit switch settings</span>
          ) : (
            device.sensorToggleRefs && <span>Toggle enables/disables sensor reporting</span>
          )}
          {!device.reachable && <span>Unreachable -- icon blinks on canvas</span>}
        </div>
      </li>
    )
  }

  const handleCanvasPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    if (
      (e.target as HTMLElement).closest(
        '.layout-room, .canvas-toolbar, .global-power-control, .global-power-stack, .layout-rotate-gizmo, .layout-floor-stack, .layout-fixture-picking-banner, .layout-error-banner',
      )
    )
      return
    panPointerRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPanX: pan.x,
      startPanY: pan.y,
      started: false,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handleCanvasPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const drag = panPointerRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    const dx = e.clientX - drag.startClientX
    const dy = e.clientY - drag.startClientY
    if (!drag.started) {
      if (Math.hypot(dx, dy) < DRAG_START_THRESHOLD_PX) return
      drag.started = true
      hasUserAdjustedViewRef.current = true
      setIsPanning(true)
      suppressRoomClickRef.current = true
    }
    setPan({ x: drag.startPanX + dx, y: drag.startPanY + dy })
  }

  const handleCanvasPointerFinish = (e: PointerEvent<HTMLDivElement>) => {
    const drag = panPointerRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    panPointerRef.current = null
    if (drag.started) {
      setTimeout(() => {
        suppressRoomClickRef.current = false
      }, 0)
    }
    setIsPanning(false)
  }

  const handleCanvasClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (suppressRoomClickRef.current) {
      suppressRoomClickRef.current = false
      return
    }
    if (fixtureDraftRoomId) return
    if (
      (e.target as HTMLElement).closest(
        '.layout-room, .layout-room-shape-overlay, .canvas-toolbar, .global-power-control, .global-power-stack, .layout-rotate-gizmo, .layout-floor-stack, .layout-error-banner',
      )
    )
      return
    setSelectedId(null)
    setShapeEditRoomId(null)
    setShapeEditVertices(null)
  }

  const handleResetZoom = () => {
    if (!rooms || !canvasSize || !positionBasis) return
    const { zoom: fitZoom, pan: fitPan } = computeFitViewForMode(view3D, rooms, canvasSize, positionBasis, isoSpinRad, isoTiltRad)
    hasUserAdjustedViewRef.current = false
    setZoom(fitZoom)
    setPan(fitPan)
  }

  const toggleView3D = () => {
    setView3D((v) => {
      const next = !v
      saveOverviewView3D(next)
      return next
    })
    if (!view3D) {
      setShapeEditRoomId(null)
      setShapeEditVertices(null)
    }
  }

  const updateIsoSpin = (deg: number) => {
    setIsoSpinDeg(deg)
    saveOverviewViewSpin(((deg % 360) + 360) % 360)
  }

  const updateIsoTilt = (deg: number) => {
    const clamped = Math.min(ISO_TILT_MAX_DEG, Math.max(ISO_TILT_MIN_DEG, deg))
    setIsoTiltDeg(clamped)
    saveOverviewViewTilt(clamped)
  }

  const gizmoTargetDiameterPx = canvasSize
    ? Math.min(180, Math.max(60, Math.round(Math.min(canvasSize.width, canvasSize.height) * 0.18)))
    : 150

  return (
    <div className={`layout-view${tvMode ? ' tv-mode' : ''}${tvMode && !selected ? ' no-sidebar' : ''}`}>
      <div
        className={`layout-canvas${isPanning ? ' panning' : ''}`}
        ref={canvasRef}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={handleCanvasPointerFinish}
        onPointerCancel={handleCanvasPointerFinish}
        onClick={handleCanvasClick}
      >
        {error && (
          <div className="layout-error-banner" role="alert" style={{ top: (tvMode ? 8 : RULER_THICKNESS_PX + 8) + 40 }}>
            <span>{error}</span>
            <button type="button" className="icon-button" aria-label="Dismiss" onClick={() => setError(null)}>
              ×
            </button>
          </div>
        )}
        {rooms && rooms.length === 0 && (
          <p className="content-placeholder">No rooms yet -- add one from the sidebar to get started.</p>
        )}
        {loading && (
          <div className="layout-loading-overlay">
            <RefreshSpinner label="Loading bridge data" />
            <p>Loading bridge data…</p>
          </div>
        )}
        <div
          className={`layout-zoom-layer${viewTransitioning ? ' animating-view' : ''}`}
          style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
          onTransitionEnd={(e) => {
            if (e.target === e.currentTarget && e.propertyName === 'transform') setViewTransitioning(false)
          }}
        >
          <div
            className="layout-3d-stage"
            style={{ transform: stageRotated ? `rotateX(${isoTiltDeg}deg) rotateZ(${isoSpinDeg}deg)` : undefined }}
            onTransitionEnd={(e) => {
              if (stageRotated && e.target === e.currentTarget && e.propertyName === 'transform') setWallsRisen(true)
            }}
          >
          <div className="layout-grid" aria-hidden="true" style={{ backgroundSize: `${BASE_PX_PER_METER}px ${BASE_PX_PER_METER}px` }} />
          <OverviewActionsProvider value={actionsValue}>
          <OverviewDisplayProvider value={displayValue}>
          <OverviewInteractionProvider value={interactionValue}>
          {positionBasis &&
            rooms?.map((room, roomIndex) => {
              const roomDevices = room.bridgeRoomId ? (devicesByBridgeRoomId.get(room.bridgeRoomId) ?? []) : []
              const groupedLightId = room.bridgeRoomId ? groupedLightIdByBridgeRoomId.get(room.bridgeRoomId) : undefined
              const roomIsOn = Boolean(groupedLightId && groupedLightById.get(groupedLightId)?.on?.on)
              const roomHasRealLight = roomDevices.some((device) => device.category === 'lights')
              const roomTemperature = room.bridgeRoomId ? temperatureByBridgeRoomId.get(room.bridgeRoomId) : undefined
              const isDropTarget = dragOverRoomId === room.id
              const roomAverageColor = !isDropTarget && room.bridgeRoomId ? (roomAverageColorByBridgeRoomId.get(room.bridgeRoomId) ?? null) : null
              const isDimmed = selected !== null && room.id !== selected.id
              return (
                <OverviewRoom
                  key={room.id}
                  room={room}
                  roomIndex={roomIndex}
                  isDesktop={isDesktop}
                  isDimmed={isDimmed}
                  roomDragPos={roomDragPos}
                  shapeEditRoomId={shapeEditRoomId}
                  shapeEditVertices={shapeEditVertices}
                  positionBasis={positionBasis}
                  positions={positions}
                  heights={heights}
                  devicesByBridgeRoomId={devicesByBridgeRoomId}
                  groupedLightId={groupedLightId}
                  roomIsOn={roomIsOn}
                  roomHasRealLight={roomHasRealLight}
                  roomTemperature={roomTemperature}
                  roomAverageColor={roomAverageColor}
                  zoom={zoom}
                />
              )
            })}
          </OverviewInteractionProvider>
          </OverviewDisplayProvider>
          </OverviewActionsProvider>
          {positionBasis &&
            rooms?.map((room, roomIndex) => (
              <OverviewRoomOutline
                key={`outline-${room.id}`}
                room={room}
                roomIndex={roomIndex}
                positionBasis={positionBasis}
                roomDragPos={roomDragPos}
                shapeEditRoomId={shapeEditRoomId}
                shapeEditVertices={shapeEditVertices}
                selectedId={selectedId}
                shapeEditOverlapRoomIds={shapeEditOverlapRoomIds}
              />
            ))}
          </div>
        </div>

        {canvasSize && !tvMode && !stageRotated && (
          <OverviewRulers horizontalTicks={horizontalRulerTicks} verticalTicks={verticalRulerTicks} unitSystem={unitSystem} />
        )}

        <FloorSwitcher floorNumbers={floorNumbers} floors={floors} currentFloorId={currentFloorId} tvMode={tvMode} onSwitchFloor={handleSwitchFloor} />

        {globalGroupedLightId && (
          <GlobalPowerControl tvMode={tvMode} globalIsOn={globalIsOn} onToggle={handleToggleGlobalPowerWithRelease} />
        )}

        <CanvasBanners
          isDesktop={isDesktop}
          tvMode={tvMode}
          editMode={editMode}
          fixtureDraftRoomId={fixtureDraftRoomId}
          onCancelFixtureDraft={() => {
            setFixtureDraftRoomId(null)
            setFixtureDraftDeviceIds(new Set())
          }}
          shapeEditRoomId={shapeEditRoomId}
        />

        <div className="canvas-toolbar-stack">
          <RotateGizmo
            stageRotated={stageRotated}
            targetDiameterPx={gizmoTargetDiameterPx}
            isoSpinDeg={isoSpinDeg}
            isoTiltDeg={isoTiltDeg}
            onSpinChange={updateIsoSpin}
            onTiltChange={updateIsoTilt}
          />

          <CanvasToolbar
            onZoomOut={() => {
              hasUserAdjustedViewRef.current = true
              setZoom((z) => clampZoom(z - ZOOM_STEP))
            }}
            onZoomIn={() => {
              hasUserAdjustedViewRef.current = true
              setZoom((z) => clampZoom(z + ZOOM_STEP))
            }}
            onResetZoom={handleResetZoom}
            resetZoomDisabled={!rooms || !canvasSize || !positionBasis}
            tvMode={tvMode}
            onToggleTvMode={() => {
              setTvMode((v) => !v)
              if (!tvMode) {
                setShapeEditRoomId(null)
                setShapeEditVertices(null)
              }
            }}
            view3D={view3D}
            onToggleView3D={toggleView3D}
            viewOptionsActive={hiddenCategories.size > 0 || hideWalls || hideFixtures || hideRoomNames || hideTemperature}
            onOpenViewOptions={() => setViewOptionsOpen(true)}
          />
        </div>
      </div>

      {isDesktop && (!tvMode || selected) && (
        <OverviewSidebar
          bridgeRoomsReady={!!bridgeRooms}
          currentBridgeId={currentBridgeId}
          selected={selected}
          onAddRoom={() => void handleOpenAdd()}
          onAddFloor={() => setAddFloorOpen(true)}
          onAddFixture={(roomId) => {
            setFixtureDraftRoomId(roomId)
            setFixtureDraftDeviceIds(new Set())
          }}
          shapeEditRoomId={shapeEditRoomId}
          isShapeEditingSelected={isShapeEditingSelected}
          onExitShapeEdit={() => {
            setShapeEditRoomId(null)
            setShapeEditVertices(null)
          }}
          editModeArmed={editModeArmed}
          setEditModeArmed={setEditModeArmed}
          onEnterShapeEdit={handleEnterShapeEdit}
          onClearSelection={() => setSelectedId(null)}
          onRequestRemove={() => setConfirmRemoveOpen(true)}
          saving={saving}
          shapeEditVertices={shapeEditVertices}
          unitSystem={unitSystem}
          selectedGroupedLightId={selectedGroupedLightId}
          selectedGroupedLight={selectedGroupedLight}
          onToggleGroupedLightPower={handleToggleSelectedRoomPower}
          onSetGroupedLightBrightness={handleSetGroupedLightBrightness}
          editingName={editingName}
          setEditingName={setEditingName}
          editName={editName}
          setEditName={setEditName}
          validEdit={validEdit}
          onSave={() => void handleSave()}
          editingDimensions={editingDimensions}
          setEditingDimensions={setEditingDimensions}
          dimensionsRowRef={dimensionsRowRef}
          editLength={editLength}
          setEditLength={setEditLength}
          editWidth={editWidth}
          setEditWidth={setEditWidth}
          editHeight={editHeight}
          setEditHeight={setEditHeight}
          onDimensionBlur={handleDimensionBlur}
          onDimensionKeyDown={handleDimensionKeyDown}
          dirty={dirty}
          bridgeRoomPickerOptions={bridgeRoomPickerOptions}
          onChangeBridgeRoom={(newBridgeRoomId) => void handleChangeBridgeRoom(newBridgeRoomId)}
          selectedRoomDevices={selectedRoomDevices}
          sortedSceneFamilies={sortedSceneFamilies}
          sortedHeyHueScenes={sortedHeyHueScenes}
          onOpenScenePicker={(bridgeRoomId) => setScenePickerBridgeRoomId(bridgeRoomId)}
          selectedSceneDisplayName={selectedSceneDisplayName}
          selectedScenePausable={selectedScenePausable}
          onPauseScene={() => void handlePauseScene()}
          positions={positions}
          fixtures={fixtures}
          onEditFixture={(fixtureId) => setFixtureEditId(fixtureId)}
          onToggleDevicePower={handleToggleDevicePower}
          renderDeviceRow={renderDeviceRow}
        />
      )}

      <AddRoomDialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        source={source}
        unitSystem={unitSystem}
        availableRooms={availableRooms}
        onAdd={handleAdd}
      />

      <AddFloorDialog
        open={addFloorOpen}
        onClose={() => setAddFloorOpen(false)}
        aboveNumber={Math.max(...floorNumbers) + 1}
        belowNumber={Math.min(...floorNumbers) - 1}
        onAdd={handleAddFloor}
      />

      <RemoveRoomDialog
        open={confirmRemoveOpen}
        roomName={selected?.name ?? ''}
        onCancel={() => setConfirmRemoveOpen(false)}
        onConfirm={handleDelete}
      />

      <DeleteBridgeRoomDialog
        open={pendingBridgeRoomDeletion !== null}
        roomName={pendingBridgeRoomDeletion?.name ?? ''}
        onClose={() => setPendingBridgeRoomDeletion(null)}
        onDeleteFromBridge={async () => {
          if (!pendingBridgeRoomDeletion) return
          await deleteBridgeRoom(source, pendingBridgeRoomDeletion.bridgeRoomId)
          await refetchBridgeRooms()
        }}
      />

      <ViewOptionsDialog
        open={viewOptionsOpen}
        hiddenCategories={hiddenCategories}
        onToggleCategory={toggleViewOptionsCategory}
        hideWalls={hideWalls}
        onToggleWalls={toggleViewOptionsWalls}
        hideFixtures={hideFixtures}
        onToggleFixtures={toggleViewOptionsFixtures}
        hideRoomNames={hideRoomNames}
        onToggleRoomNames={toggleViewOptionsRoomNames}
        hideTemperature={hideTemperature}
        onToggleTemperature={toggleViewOptionsTemperature}
        onClose={() => setViewOptionsOpen(false)}
      />

      <FixtureShapeDialog
        open={pendingFixtureShapeChoice !== null}
        onChoose={(shape) => void handleChooseFixtureShape(shape)}
        onClose={() => void handleChooseFixtureShape('skip')}
      />

      <LightEditDialog
        open={colorPickerDeviceId !== null}
        initialHue={colorPickerDevice?.hue ?? 0}
        initialSat={colorPickerDevice?.sat ?? 254}
        initialCt={colorPickerDevice?.mirek ?? 366}
        initialBri={Math.max(1, Math.round(((colorPickerDevice?.brightness ?? 100) / 100) * 254))}
        initialColorMode={colorPickerDevice?.mirekValid ? 'ct' : undefined}
        ctRange={colorPickerDevice?.ctRange}
        gradient={colorPickerDevice?.gradientInfo}
        onClose={() => setColorPickerDeviceId(null)}
        onPickColor={(hue, sat) =>
          colorPickerDevice?.lightId ? handleSetDeviceColor(colorPickerDevice.lightId, hue, sat) : Promise.resolve()
        }
        onPickColorTemp={(mirek) =>
          colorPickerDevice?.lightId ? handleSetDeviceColorTemp(colorPickerDevice.lightId, mirek) : Promise.resolve()
        }
        onPickBrightness={(bri) =>
          colorPickerDevice?.lightId
            ? handleSetDeviceBrightness(colorPickerDevice.lightId, Math.round((bri / 254) * 100))
            : Promise.resolve()
        }
        onPickGradient={(points, mode) =>
          colorPickerDevice?.lightId ? handleSetDeviceGradient(colorPickerDevice.lightId, points, mode) : Promise.resolve()
        }
        lightConfig={
          colorPickerDevice?.lightId
            ? {
                initialFunction: colorPickerDevice.function,
                initialPowerupPreset: colorPickerDevice.powerupPreset,
                onPickFunction: (fn) => handleSetDeviceFunction(colorPickerDevice.lightId!, fn),
                onPickPowerup: (powerup) => handleSetDevicePowerup(colorPickerDevice.lightId!, powerup),
              }
            : undefined
        }
        onUnposition={
          colorPickerDevice && positions[colorPickerDevice.id]
            ? () => handleUnpositionDevice(colorPickerDevice.id)
            : undefined
        }
        name={
          colorPickerDevice
            ? { value: colorPickerDevice.name, onRename: (next) => handleRenameDevice(colorPickerDevice.id, next) }
            : undefined
        }
        room={
          colorPickerDevice && selected?.bridgeRoomId && bridgeRooms
            ? {
                currentRoomId: selected.bridgeRoomId,
                rooms: bridgeRooms.map((r) => ({ id: r.id, name: r.metadata?.name ?? r.id })),
                onPickRoom: (roomId) => handlePickDeviceRoom(colorPickerDevice.id, roomId),
              }
            : undefined
        }
      />

      <SwitchEditDialog
        open={switchEditDeviceId !== null}
        source={source}
        deviceId={switchEditDeviceId ?? ''}
        deviceName={switchEditDevice?.name ?? ''}
        onClose={() => setSwitchEditDeviceId(null)}
      />

      <DeviceRoomEditDialog
        open={roomEditDeviceId !== null}
        source={source}
        deviceId={roomEditDeviceId ?? ''}
        deviceName={selectedRoomDevices.find((d) => d.id === roomEditDeviceId)?.name ?? ''}
        onSaved={() => void refetchBridgeRooms()}
        onClose={() => setRoomEditDeviceId(null)}
      />

      <FixtureEditDialog
        open={fixtureEditId !== null}
        fixtureId={fixtureEditId}
        fixtureName={fixtures.find((f) => f.id === fixtureEditId)?.name ?? ''}
        onRename={handleRenameFixture}
        onDelete={handleUngroupFixture}
        onClose={() => setFixtureEditId(null)}
      />

      {scenePickerBridgeRoomId && (
        <SceneOverlayPicker
          families={sceneFamilies}
          scenes={scenes ?? []}
          heyHueScenes={heyHueScenes}
          target={{ id: scenePickerBridgeRoomId, rtype: 'room' }}
          rooms={bridgeRooms ?? []}
          zones={[]}
          devices={devices ?? []}
          lights={lights ?? []}
          onPickFamily={(familyId) => void handleActivateSceneFamily(familyId, scenePickerBridgeRoomId)}
          onPickNative={(sceneId) => void handleApplyHeyHueScene(sceneId, scenePickerBridgeRoomId)}
          onClose={() => setScenePickerBridgeRoomId(null)}
        />
      )}
      <span ref={canvasDragGhostRef} className="room-device-icon room-device-drag-ghost" aria-hidden="true" />
      {hoverToolbox && (
        <DeviceHoverToolbox
          hoverToolbox={hoverToolbox}
          view3D={view3D}
          isHeightDragging={heightDragDeviceId === hoverToolbox.device.id}
          onMouseEnter={cancelHoverToolboxClose}
          onMouseLeave={() => scheduleHoverToolboxClose(hoverToolbox.device.id)}
          onMoveDragStart={(e) => {
            const { device, room } = hoverToolbox
            if (!room.bridgeRoomId) return
            setDragging({ deviceId: device.id, fromBridgeRoomId: room.bridgeRoomId })
            e.dataTransfer.effectAllowed = 'move'
          }}
          onMoveDragEnd={() => {
            setDragging(null)
            setDragOverRoomId(null)
          }}
          onMoveClick={() => {
            if (view3D) {
              setView3D(false)
              setHoverToolbox(null)
            }
          }}
          onHeightClick={() => {
            const { device } = hoverToolbox
            setHoverToolbox(null)
            if (heightDragDeviceId === device.id) {
              setHeightDragDeviceId(null)
              return
            }
            setView3D(true)
            setHeightDragDeviceId(device.id)
          }}
        />
      )}
    </div>
  )
}
