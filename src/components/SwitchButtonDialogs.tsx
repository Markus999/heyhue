import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type MouseEvent } from 'react'
import type { BridgeGroup, BridgeLightRef, BridgeScene, BridgeSource, Device } from '../lib/bridgeSource'
import type { SceneFamily } from '../api/hueSceneFamilies'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'
import { MIN_SCENE_CYCLE_STEPS, newSceneCycleStep } from '../lib/switchSceneCycle'
import {
  findDuplicateStartIndex,
  formatTime,
  newSlotForNow,
  slotEnd,
  sortSlots,
  type TimeSlotDraft,
} from '../lib/switchTimeBased'
import { ScenePicker } from './ScenePicker'
import { TimeSlotPicker } from './TimeSlotPicker'

export interface SceneTarget {
  id: string
  name: string
  rtype: 'room' | 'zone' | 'bridge_home'
}

export interface ScenePickerContext {
  source: BridgeSource
  families: SceneFamily[]
  rooms: BridgeGroup[]
  zones: BridgeGroup[]
  devices: Device[]
  lights: BridgeLightRef[]
  onFamiliesChange: (families: SceneFamily[]) => void
}

function handleSelectableKeyDown(e: KeyboardEvent<HTMLDivElement>, onSelect: () => void) {
  if (e.key !== 'Enter' && e.key !== ' ') return
  e.preventDefault()
  onSelect()
}

interface PressOption {
  id: string
  name: string
  description: string
  hasSubOptions?: boolean
  longPressAction?: string
  shortPressAction?: string
}

const PRESS_OPTION_GROUPS: { label: string; options: PressOption[] }[] = [
  {
    label: 'Turn lighting on',
    options: [
      {
        id: 'time_based',
        name: 'Time-based light',
        description: 'Your lights mimic natural light based on time of day or your own custom schedule.',
        hasSubOptions: true,
      },
      {
        id: 'scene_cycle',
        name: 'Scene cycle',
        description: 'Your lights change through the selected scenes with every press.',
        hasSubOptions: true,
      },
      {
        id: 'single_scene',
        name: 'Single scene',
        description: 'Your lights always show the same scene when you press this button.',
        hasSubOptions: true,
      },
    ],
  },
  {
    label: 'Make lighting brighter or dimmer',
    options: [
      {
        id: 'brighten',
        name: 'Brighten',
        description: 'Your lights get brighter, step by step, with every press.',
        shortPressAction: 'dim_up',
      },
      {
        id: 'dim',
        name: 'Dim',
        description: 'Your lights get dimmer, step by step, with every press, down to the minimum brightness.',
        shortPressAction: 'dim_down',
      },
    ],
  },
  {
    label: 'Turn lighting off',
    options: [
      { id: 'lights_off', name: 'Lights off', description: 'Turns off the selected lights.', shortPressAction: 'all_off' },
      {
        id: 'home_off',
        name: 'Turn off entire home',
        description: 'Turns off every light in your home.',
        shortPressAction: 'home_off',
      },
    ],
  },
  {
    label: 'Nothing happens',
    options: [
      {
        id: 'do_nothing',
        name: 'Do nothing',
        description: "This button press won't do anything.",
        shortPressAction: 'do_nothing',
      },
    ],
  },
]

const PRESS_HOLD_OPTION_GROUPS: { label: string; options: PressOption[] }[] = [
  {
    label: 'Turn lighting on',
    options: [
      {
        id: 'time_based',
        name: 'Time-based light',
        description: 'Your lights mimic natural light based on time of day or your own custom schedule.',
        hasSubOptions: true,
      },
      {
        id: 'single_scene',
        name: 'Single scene',
        description: 'Your lights always show the same scene while you hold this button.',
        hasSubOptions: true,
      },
    ],
  },
  {
    label: 'Make lighting brighter or dimmer',
    options: [
      {
        id: 'brighten',
        name: 'Brighten',
        description: 'Your lights get brighter, step by step, while you hold the button.',
        longPressAction: 'dim_up',
      },
      {
        id: 'dim',
        name: 'Dim',
        description: 'Your lights get dimmer, step by step, while you hold the button.',
        longPressAction: 'dim_down',
      },
      {
        id: 'dim_alternate',
        name: 'Brighten and dim alternately',
        description: 'Hold to brighten; hold again within 3 seconds to dim instead.',
        longPressAction: 'dim_alternate',
      },
    ],
  },
  {
    label: 'Turn lighting off',
    options: [
      { id: 'lights_off', name: 'Lights off', description: 'Turns off the selected lights.', longPressAction: 'all_off' },
      {
        id: 'home_off',
        name: 'Turn off entire home',
        description: 'Turns off every light in your home.',
        longPressAction: 'home_off',
      },
    ],
  },
  {
    label: 'Nothing happens',
    options: [
      {
        id: 'do_nothing',
        name: 'Do nothing',
        description: "Holding this button won't do anything.",
        longPressAction: 'do_nothing',
      },
    ],
  },
]

export function pressOptionName(kind: 'press' | 'pressHold', id: string): string | undefined {
  const groups = kind === 'pressHold' ? PRESS_HOLD_OPTION_GROUPS : PRESS_OPTION_GROUPS
  for (const group of groups) {
    const found = group.options.find((option) => option.id === id)
    if (found) return found.name
  }
  return undefined
}

interface PressActionDialogProps {
  open: boolean
  kind: 'press' | 'pressHold'
  title: string
  currentValueSummary: string
  initialSelectedOptionId: string | null
  timeFormat: '24h' | '12h'
  initialTimeSlots: TimeSlotDraft[]
  initialSingleSceneIds: (string | null)[]
  initialSceneCycleIds: (string | null)[][]
  initialSmartOnOff: boolean
  targets: SceneTarget[]
  scenes: BridgeScene[]
  scenePicker: ScenePickerContext
  onConfirmTimeBasedSlots: (slots: TimeSlotDraft[], smartOnOff: boolean) => void
  onConfirmSingleScene: (sceneIds: (string | null)[], smartOnOff: boolean) => void
  onConfirmSceneCycle: (sceneIdsByStep: (string | null)[][], smartOnOff: boolean) => void
  onConfirmShortPressAction: (action: string) => void
  onConfirmLongPressAction: (action: string) => void
  onClose: () => void
}

export function PressActionDialog({
  open,
  kind,
  title,
  currentValueSummary,
  initialSelectedOptionId,
  timeFormat,
  initialTimeSlots,
  initialSingleSceneIds,
  initialSceneCycleIds,
  initialSmartOnOff,
  targets,
  scenes,
  scenePicker,
  onConfirmTimeBasedSlots,
  onConfirmSingleScene,
  onConfirmSceneCycle,
  onConfirmShortPressAction,
  onConfirmLongPressAction,
  onClose,
}: PressActionDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [subOption, setSubOption] = useState<{ id: string; name: string } | null>(null)
  const [timeBasedOpen, setTimeBasedOpen] = useState(false)
  const [singleSceneOpen, setSingleSceneOpen] = useState(false)
  const [sceneCycleOpen, setSceneCycleOpen] = useState(false)
  const groups = kind === 'pressHold' ? PRESS_HOLD_OPTION_GROUPS : PRESS_OPTION_GROUPS

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      setSelectedId(initialSelectedOptionId)
      dialog.showModal()
    }
    if (!open && dialog.open) dialog.close()
  }, [open, initialSelectedOptionId])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    dialog.addEventListener('close', onClose)
    return () => dialog.removeEventListener('close', onClose)
  }, [onClose])

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) dialog.close()
  }

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <h3>{title}</h3>
      <p className="field-hint">{currentValueSummary}</p>
      {groups.map((group) => (
        <div key={group.label}>
          <p className="switch-target-section-label">{group.label}</p>
          <div className="entry-list">
            {group.options.map((option) => {
              const handleSelect = () => {
                setSelectedId(option.id)
                if (option.id === 'time_based') {
                  setTimeBasedOpen(true)
                } else if (option.id === 'single_scene') {
                  setSingleSceneOpen(true)
                } else if (option.id === 'scene_cycle') {
                  setSceneCycleOpen(true)
                } else if (option.hasSubOptions) {
                  setSubOption({ id: option.id, name: option.name })
                } else if (option.shortPressAction && kind === 'press') {
                  onConfirmShortPressAction(option.shortPressAction)
                } else if (option.longPressAction) {
                  onConfirmLongPressAction(option.longPressAction)
                }
              }
              return (
                <div
                  key={option.id}
                  className={`entry-item selectable${selectedId === option.id ? ' selected' : ''}`}
                  role="button"
                  tabIndex={0}
                  onClick={handleSelect}
                  onKeyDown={(e) => handleSelectableKeyDown(e, handleSelect)}
                >
                  <strong>{option.name}</strong>
                  <p className="field-hint">{option.description}</p>
                </div>
              )
            })}
          </div>
        </div>
      ))}
      <div className="dialog-actions">
        <button type="button" onClick={() => dialogRef.current?.close()}>
          Done
        </button>
      </div>

      <PressSubOptionDialog open={subOption !== null} name={subOption?.name ?? ''} onClose={() => setSubOption(null)} />

      <TimeBasedLightDialog
        open={timeBasedOpen}
        initialSlots={initialTimeSlots}
        initialSmartOnOff={initialSmartOnOff}
        targets={targets}
        scenes={scenes}
        scenePicker={scenePicker}
        timeFormat={timeFormat}
        onConfirm={(slots, smartOnOff) => {
          onConfirmTimeBasedSlots(slots, smartOnOff)
          setTimeBasedOpen(false)
        }}
        onClose={() => setTimeBasedOpen(false)}
      />

      <SingleSceneDialog
        open={singleSceneOpen}
        initialSceneIds={initialSingleSceneIds}
        initialSmartOnOff={initialSmartOnOff}
        targets={targets}
        scenes={scenes}
        scenePicker={scenePicker}
        onConfirm={(sceneIds, smartOnOff) => {
          onConfirmSingleScene(sceneIds, smartOnOff)
          setSingleSceneOpen(false)
        }}
        onClose={() => setSingleSceneOpen(false)}
      />

      <SceneCycleDialog
        open={sceneCycleOpen}
        initialSceneIds={initialSceneCycleIds}
        initialSmartOnOff={initialSmartOnOff}
        targets={targets}
        scenes={scenes}
        scenePicker={scenePicker}
        onConfirm={(sceneIdsByStep, smartOnOff) => {
          onConfirmSceneCycle(sceneIdsByStep, smartOnOff)
          setSceneCycleOpen(false)
        }}
        onClose={() => setSceneCycleOpen(false)}
      />
    </dialog>
  )
}

interface PressSubOptionDialogProps {
  open: boolean
  name: string
  onClose: () => void
}

function PressSubOptionDialog({ open, name, onClose }: PressSubOptionDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    dialog.addEventListener('close', onClose)
    return () => dialog.removeEventListener('close', onClose)
  }, [onClose])

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) dialog.close()
  }

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <h3>{name}</h3>
      <p className="field-hint">Setting this up isn't built yet.</p>
      <div className="dialog-actions">
        <button type="button" onClick={() => dialogRef.current?.close()}>
          Done
        </button>
      </div>
    </dialog>
  )
}

interface SingleSceneDialogProps {
  open: boolean
  initialSceneIds: (string | null)[]
  initialSmartOnOff: boolean
  targets: SceneTarget[]
  scenes: BridgeScene[]
  scenePicker: ScenePickerContext
  onConfirm: (sceneIds: (string | null)[], smartOnOff: boolean) => void
  onClose: () => void
}

function SingleSceneDialog({
  open,
  initialSceneIds,
  initialSmartOnOff,
  targets,
  scenes,
  scenePicker,
  onConfirm,
  onClose,
}: SingleSceneDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [sceneIds, setSceneIds] = useState<(string | null)[]>([])
  const [smartOnOff, setSmartOnOff] = useState(false)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      setSceneIds(initialSceneIds.length === targets.length ? initialSceneIds : targets.map(() => null))
      setSmartOnOff(initialSmartOnOff)
      dialog.showModal()
    }
    if (!open && dialog.open) dialog.close()
  }, [open, initialSceneIds, initialSmartOnOff, targets])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    dialog.addEventListener('close', onClose)
    return () => dialog.removeEventListener('close', onClose)
  }, [onClose])

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) dialog.close()
  }

  const allScenesChosen = sceneIds.length > 0 && sceneIds.every((id) => id)

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <h3>Single scene</h3>
      {targets.map((target, index) => (
        <label key={target.id} className="field">
          <span>{targets.length > 1 ? target.name : 'Scene'}</span>
          <ScenePicker
            name={`single-scene-scene-${index}`}
            source={scenePicker.source}
            families={scenePicker.families}
            scenes={scenes}
            target={target}
            rooms={scenePicker.rooms}
            zones={scenePicker.zones}
            devices={scenePicker.devices}
            lights={scenePicker.lights}
            value={sceneIds[index] ?? null}
            onFamiliesChange={scenePicker.onFamiliesChange}
            onChange={(sceneId) => setSceneIds((prev) => prev.map((id, i) => (i === index ? sceneId : id)))}
          />
        </label>
      ))}
      <p className="switch-target-section-label">Advanced</p>
      <label className="checkbox-row">
        <input type="checkbox" checked={smartOnOff} onChange={(e) => setSmartOnOff(e.target.checked)} />
        Smart on/off
      </label>
      <p className="field-hint">
        Disabled, this button only turns lights on. Enabled, pressing again within 3s re-triggers
        this scene; pressing more than 3s later turns the lights off instead.
      </p>
      <div className="dialog-actions">
        <button type="button" onClick={() => dialogRef.current?.close()}>
          Cancel
        </button>
        <button
          type="button"
          disabled={!allScenesChosen}
          onClick={() => {
            if (!allScenesChosen) return
            onConfirm(sceneIds, smartOnOff)
            dialogRef.current?.close()
          }}
        >
          Done
        </button>
      </div>
    </dialog>
  )
}

interface SceneCycleDialogProps {
  open: boolean
  initialSceneIds: (string | null)[][]
  initialSmartOnOff: boolean
  targets: SceneTarget[]
  scenes: BridgeScene[]
  scenePicker: ScenePickerContext
  onConfirm: (sceneIdsByStep: (string | null)[][], smartOnOff: boolean) => void
  onClose: () => void
}

function SceneCycleDialog({
  open,
  initialSceneIds,
  initialSmartOnOff,
  targets,
  scenes,
  scenePicker,
  onConfirm,
  onClose,
}: SceneCycleDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [sceneIdsByStep, setSceneIdsByStep] = useState<(string | null)[][]>([])
  const [smartOnOff, setSmartOnOff] = useState(false)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      setSceneIdsByStep(
        initialSceneIds.length > 0
          ? initialSceneIds
          : Array.from({ length: MIN_SCENE_CYCLE_STEPS }, () => newSceneCycleStep(targets.length)),
      )
      setSmartOnOff(initialSmartOnOff)
      dialog.showModal()
    }
    if (!open && dialog.open) dialog.close()
  }, [open, initialSceneIds, initialSmartOnOff, targets])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    dialog.addEventListener('close', onClose)
    return () => dialog.removeEventListener('close', onClose)
  }, [onClose])

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) dialog.close()
  }

  const handleAddStep = () => setSceneIdsByStep((prev) => [...prev, newSceneCycleStep(targets.length)])

  const removeStep = (index: number) => {
    if (sceneIdsByStep.length <= MIN_SCENE_CYCLE_STEPS) return
    setSceneIdsByStep((prev) => prev.filter((_, i) => i !== index))
  }

  const moveStep = (index: number, direction: -1 | 1) => {
    setSceneIdsByStep((prev) => {
      const target = index + direction
      if (target < 0 || target >= prev.length) return prev
      const next = [...prev]
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
  }

  const allScenesChosen = sceneIdsByStep.every((step) => step.length > 0 && step.every((id) => id))

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <div className="entry-header">
        <h3>Scene cycle</h3>
        <button type="button" className="icon-button" aria-label="Add step" onClick={handleAddStep}>
          +
        </button>
      </div>
      <p className="field-hint">Each press advances to the next scene, wrapping back to the first after the last.</p>
      <div className="entry-list">
        {sceneIdsByStep.map((step, stepIndex) => (
          <div key={stepIndex} className="entry-item">
            <strong>Step {stepIndex + 1}</strong>
            <div className="switch-scene-cycle-actions-row">
              <div className="entry-header-actions">
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Move step up"
                  disabled={stepIndex === 0}
                  onClick={() => moveStep(stepIndex, -1)}
                >
                  ▲
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Move step down"
                  disabled={stepIndex === sceneIdsByStep.length - 1}
                  onClick={() => moveStep(stepIndex, 1)}
                >
                  ▼
                </button>
                {sceneIdsByStep.length > MIN_SCENE_CYCLE_STEPS && (
                  <button type="button" className="icon-button" aria-label="Remove step" onClick={() => removeStep(stepIndex)}>
                    ✕
                  </button>
                )}
              </div>
            </div>
            <div className={`switch-scene-cycle-row${targets.length > 1 ? ' switch-scene-cycle-row-multi' : ''}`}>
              {targets.map((target, targetIndex) => (
                <label key={target.id} className="field">
                  {targets.length > 1 && <span>{target.name}</span>}
                  <ScenePicker
                    name={`scene-cycle-step-${stepIndex}-${targetIndex}`}
                    aria-label={`Step ${stepIndex + 1}${targets.length > 1 ? ` (${target.name})` : ''} scene`}
                    source={scenePicker.source}
                    families={scenePicker.families}
                    scenes={scenes}
                    target={target}
                    rooms={scenePicker.rooms}
                    zones={scenePicker.zones}
                    devices={scenePicker.devices}
                    lights={scenePicker.lights}
                    value={step[targetIndex] ?? null}
                    onFamiliesChange={scenePicker.onFamiliesChange}
                    onChange={(sceneId) =>
                      setSceneIdsByStep((prev) =>
                        prev.map((s, i) => (i === stepIndex ? s.map((id, j) => (j === targetIndex ? sceneId : id)) : s)),
                      )
                    }
                  />
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>
      <p className="switch-target-section-label">Advanced</p>
      <label className="checkbox-row">
        <input type="checkbox" checked={smartOnOff} onChange={(e) => setSmartOnOff(e.target.checked)} />
        Smart on/off
      </label>
      <p className="field-hint">
        Disabled, this button only turns lights on. Enabled, pressing again within 3s cycles to the
        next scene; pressing more than 3s later turns the lights off instead.
      </p>
      <div className="dialog-actions">
        <button type="button" onClick={() => dialogRef.current?.close()}>
          Cancel
        </button>
        <button
          type="button"
          disabled={!allScenesChosen}
          onClick={() => {
            if (!allScenesChosen) return
            onConfirm(sceneIdsByStep, smartOnOff)
            dialogRef.current?.close()
          }}
        >
          Done
        </button>
      </div>
    </dialog>
  )
}

type PendingOverwrite =
  | { kind: 'add'; candidate: TimeSlotDraft; duplicateIndex: number }
  | { kind: 'edit'; index: number; hour: number; minute: number; duplicateIndex: number }

interface TimeBasedLightDialogProps {
  open: boolean
  initialSlots: TimeSlotDraft[]
  initialSmartOnOff: boolean
  targets: SceneTarget[]
  scenes: BridgeScene[]
  scenePicker: ScenePickerContext
  timeFormat: '24h' | '12h'
  onConfirm: (slots: TimeSlotDraft[], smartOnOff: boolean) => void
  onClose: () => void
}

function TimeBasedLightDialog({
  open,
  initialSlots,
  initialSmartOnOff,
  targets,
  scenes,
  scenePicker,
  timeFormat,
  onConfirm,
  onClose,
}: TimeBasedLightDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const overwriteDialogRef = useRef<HTMLDialogElement>(null)
  const [slots, setSlots] = useState<TimeSlotDraft[]>(initialSlots)
  const [smartOnOff, setSmartOnOff] = useState(false)
  const [editingIndex, setEditingIndex] = useState<number | null>(null)
  const [pendingOverwrite, setPendingOverwrite] = useState<PendingOverwrite | null>(null)

  useEffect(() => {
    const overwriteDialog = overwriteDialogRef.current
    if (!overwriteDialog) return
    if (pendingOverwrite && !overwriteDialog.open) overwriteDialog.showModal()
    if (!pendingOverwrite && overwriteDialog.open) overwriteDialog.close()
  }, [pendingOverwrite])

  useEffect(() => {
    const overwriteDialog = overwriteDialogRef.current
    if (!overwriteDialog) return
    const onOverwriteDialogClose = () => setPendingOverwrite(null)
    overwriteDialog.addEventListener('close', onOverwriteDialogClose)
    return () => overwriteDialog.removeEventListener('close', onOverwriteDialogClose)
  }, [])
  const initialSlotsRef = useRef(initialSlots)
  useEffect(() => {
    initialSlotsRef.current = initialSlots
  })

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      setSlots(sortSlots(initialSlotsRef.current))
      setSmartOnOff(initialSmartOnOff)
      setPendingOverwrite(null)
      dialog.showModal()
    }
    if (!open && dialog.open) dialog.close()
  }, [open, initialSmartOnOff])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    dialog.addEventListener('close', onClose)
    return () => dialog.removeEventListener('close', onClose)
  }, [onClose])

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) dialog.close()
  }

  const handleOverwriteBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    const dialog = overwriteDialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) dialog.close()
  }

  const handleAddSlot = () => {
    const candidate = newSlotForNow(targets.length)
    const duplicateIndex = findDuplicateStartIndex(slots, candidate.hour, candidate.minute)
    if (duplicateIndex !== -1) {
      setPendingOverwrite({ kind: 'add', candidate, duplicateIndex })
      return
    }
    setSlots((prev) => sortSlots([...prev, candidate]))
  }

  const handleTimeConfirmed = (index: number, hour: number, minute: number) => {
    const duplicateIndex = findDuplicateStartIndex(slots, hour, minute, index)
    if (duplicateIndex !== -1) {
      setPendingOverwrite({ kind: 'edit', index, hour, minute, duplicateIndex })
      return
    }
    setSlots((prev) => sortSlots(prev.map((s, i) => (i === index ? { ...s, hour, minute } : s))))
  }

  const confirmOverwrite = () => {
    if (!pendingOverwrite) return
    if (pendingOverwrite.kind === 'add') {
      const { candidate, duplicateIndex } = pendingOverwrite
      setSlots((prev) => sortSlots([...prev.filter((_, i) => i !== duplicateIndex), candidate]))
    } else {
      const { index, duplicateIndex, hour, minute } = pendingOverwrite
      setSlots((prev) => {
        const edited = { ...prev[index], hour, minute }
        return sortSlots([...prev.filter((_, i) => i !== index && i !== duplicateIndex), edited])
      })
    }
    setPendingOverwrite(null)
  }

  const removeSlot = (index: number) => {
    if (slots.length <= 2) return
    setSlots((prev) => prev.filter((_, i) => i !== index))
  }

  const allScenesChosen = slots.every((s) => s.sceneIds.length > 0 && s.sceneIds.every((id) => id))

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <div className="entry-header">
        <h3>Time-based light</h3>
        <button type="button" className="icon-button" aria-label="Add time range" onClick={handleAddSlot}>
          +
        </button>
      </div>
      <div className="entry-list">
        {slots.map((slot, index) => {
          const end = slotEnd(slots, index)
          return (
            <div key={`${slot.hour}:${slot.minute}`} className="entry-item">
              <div className="entry-header">
                <span>
                  <button type="button" className="link-button" onClick={() => setEditingIndex(index)}>
                    {formatTime(slot.hour, slot.minute, timeFormat)}
                  </button>
                  <span> - {formatTime(end.hour, end.minute, timeFormat)}</span>
                </span>
                {slots.length > 2 && (
                  <button type="button" className="icon-button" aria-label="Remove time range" onClick={() => removeSlot(index)}>
                    ✕
                  </button>
                )}
              </div>
              {targets.map((target, targetIndex) => (
                <label key={target.id} className="field">
                  <span>{targets.length > 1 ? target.name : 'Scene'}</span>
                  <ScenePicker
                    name={`time-slot-scene-${index}-${targetIndex}`}
                    source={scenePicker.source}
                    families={scenePicker.families}
                    scenes={scenes}
                    target={target}
                    rooms={scenePicker.rooms}
                    zones={scenePicker.zones}
                    devices={scenePicker.devices}
                    lights={scenePicker.lights}
                    value={slot.sceneIds[targetIndex] ?? null}
                    onFamiliesChange={scenePicker.onFamiliesChange}
                    onChange={(sceneId) =>
                      setSlots((prev) =>
                        prev.map((s, i) =>
                          i === index ? { ...s, sceneIds: s.sceneIds.map((id, j) => (j === targetIndex ? sceneId : id)) } : s,
                        ),
                      )
                    }
                  />
                </label>
              ))}
            </div>
          )
        })}
      </div>

      <p className="switch-target-section-label">Advanced</p>
      <label className="checkbox-row">
        <input type="checkbox" checked={smartOnOff} onChange={(e) => setSmartOnOff(e.target.checked)} />
        Smart on/off
      </label>
      <p className="field-hint">
        Disabled, this button only turns lights on. Enabled, pressing again within 3s cycles to the
        next slot's scene; pressing more than 3s later turns the lights off instead.
      </p>

      <div className="dialog-actions">
        <button type="button" onClick={() => dialogRef.current?.close()}>
          Cancel
        </button>
        <button
          type="button"
          disabled={!allScenesChosen}
          onClick={() => {
            onConfirm(slots, smartOnOff)
            dialogRef.current?.close()
          }}
        >
          Done
        </button>
      </div>

      <TimeSlotPicker
        open={editingIndex !== null}
        initialHour={editingIndex !== null ? slots[editingIndex].hour : 0}
        initialMinute={editingIndex !== null ? slots[editingIndex].minute : 0}
        timeFormat={timeFormat}
        onConfirm={(hour, minute) => {
          if (editingIndex !== null) handleTimeConfirmed(editingIndex, hour, minute)
        }}
        onClose={() => setEditingIndex(null)}
      />

      <dialog ref={overwriteDialogRef} className="form-dialog" onClick={handleOverwriteBackdropClick}>
        <h3>Overwrite this time range?</h3>
        <p className="field-hint">
          {pendingOverwrite &&
            `A time range already starts at ${formatTime(
              pendingOverwrite.kind === 'add' ? pendingOverwrite.candidate.hour : pendingOverwrite.hour,
              pendingOverwrite.kind === 'add' ? pendingOverwrite.candidate.minute : pendingOverwrite.minute,
              timeFormat,
            )} -- overwrite its scene?`}
        </p>
        <div className="dialog-actions">
          <button type="button" onClick={() => setPendingOverwrite(null)}>
            Cancel
          </button>
          <button type="button" onClick={confirmOverwrite}>
            Overwrite
          </button>
        </div>
      </dialog>
    </dialog>
  )
}

interface CreateZoneDialogProps {
  open: boolean
  defaultName: string
  creating: boolean
  error: string | null
  onCreate: (name: string) => void
  onClose: () => void
}

const MAX_ZONE_NAME_LENGTH = 32

export function CreateZoneDialog({ open, defaultName, creating, error, onCreate, onClose }: CreateZoneDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState(defaultName)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      setName(defaultName)
      dialog.showModal()
    }
    if (!open && dialog.open) dialog.close()
  }, [open, defaultName])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    dialog.addEventListener('close', onClose)
    return () => dialog.removeEventListener('close', onClose)
  }, [onClose])

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) dialog.close()
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return
    onCreate(trimmed)
  }

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <h3>Create zone</h3>
      <p className="field-hint">
        This button's target covers more than one room -- same as the Hue app, that needs its own zone.
      </p>
      <form onSubmit={handleSubmit}>
        <label className="field">
          <span>
            Name ({name.length}/{MAX_ZONE_NAME_LENGTH})
          </span>
          <input
            type="text"
            name="create-zone-name"
            value={name}
            maxLength={MAX_ZONE_NAME_LENGTH}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </label>
        {error && (
          <p role="alert" className="field">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" onClick={() => dialogRef.current?.close()} disabled={creating}>
            Cancel
          </button>
          <button type="submit" disabled={creating || !name.trim()}>
            {creating ? 'Creating…' : 'Create'}
          </button>
        </div>
      </form>
    </dialog>
  )
}

interface OnDimOffOption {
  id: string
  name: string
  description: string
  action: string
}

const ON_DIM_OFF_OPTIONS: OnDimOffOption[] = [
  {
    id: 'dim_to_min',
    name: 'Dim to minimal brightness',
    description: "Your lights dim down but don't go all the way off.",
    action: 'clamp',
  },
  {
    id: 'dim_to_off',
    name: 'Dim to off',
    description: 'Your lights dim down until they turn off.',
    action: 'all_off',
  },
]

export function onDimOffOptionName(id: string): string | undefined {
  return ON_DIM_OFF_OPTIONS.find((option) => option.id === id)?.name
}

interface OnDimOffDialogProps {
  open: boolean
  initialSelectedOptionId: string | null
  onConfirm: (action: string) => void
  onClose: () => void
}

export function OnDimOffDialog({ open, initialSelectedOptionId, onConfirm, onClose }: OnDimOffDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      setSelectedId(initialSelectedOptionId)
      dialog.showModal()
    }
    if (!open && dialog.open) dialog.close()
  }, [open, initialSelectedOptionId])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    dialog.addEventListener('close', onClose)
    return () => dialog.removeEventListener('close', onClose)
  }, [onClose])

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) dialog.close()
  }

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <h3>When the lights are on</h3>
      <div className="entry-list">
        {ON_DIM_OFF_OPTIONS.map((option) => {
          const handleSelect = () => {
            setSelectedId(option.id)
            if (option.action) onConfirm(option.action)
          }
          return (
            <div
              key={option.id}
              className={`entry-item selectable${selectedId === option.id ? ' selected' : ''}`}
              role="button"
              tabIndex={0}
              onClick={handleSelect}
              onKeyDown={(e) => handleSelectableKeyDown(e, handleSelect)}
            >
              <strong>{option.name}</strong>
              <p className="field-hint">{option.description}</p>
            </div>
          )
        })}
      </div>
      <div className="dialog-actions">
        <button type="button" onClick={() => dialogRef.current?.close()}>
          Done
        </button>
      </div>
    </dialog>
  )
}

interface OnDimOnDialogProps {
  open: boolean
  initialSelection: { kind: 'last_on' } | { kind: 'scene'; sceneId: string } | null
  scenes: BridgeScene[]
  onConfirm: (selection: { kind: 'last_on' } | { kind: 'scene'; sceneId: string }) => void
  onClose: () => void
}

export function OnDimOnDialog({ open, initialSelection, scenes, onConfirm, onClose }: OnDimOnDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [lastOn, setLastOn] = useState(false)
  const [sceneId, setSceneId] = useState<string | null>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      setLastOn(initialSelection?.kind === 'last_on')
      setSceneId(initialSelection?.kind === 'scene' ? initialSelection.sceneId : null)
      dialog.showModal()
    }
    if (!open && dialog.open) dialog.close()
  }, [open, initialSelection])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    dialog.addEventListener('close', onClose)
    return () => dialog.removeEventListener('close', onClose)
  }, [onClose])

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) dialog.close()
  }

  const handleSelectLastOn = () => {
    setLastOn(true)
    setSceneId(null)
  }

  const somethingChosen = lastOn || sceneId !== null

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <h3>When the lights are off</h3>
      <div className="entry-list">
        <div
          className={`entry-item selectable${lastOn ? ' selected' : ''}`}
          role="button"
          tabIndex={0}
          onClick={handleSelectLastOn}
          onKeyDown={(e) => handleSelectableKeyDown(e, handleSelectLastOn)}
        >
          <strong>Return to last state</strong>
          <p className="field-hint">Your lights come back exactly how they were before they turned off.</p>
        </div>
      </div>
      <label className="field">
        <span>Or recall a scene</span>
        <select
          name="on-dim-on-scene"
          value={sceneId ?? ''}
          onChange={(e) => {
            const value = e.target.value || null
            setSceneId(value)
            if (value) setLastOn(false)
          }}
        >
          <option value="">Choose a scene...</option>
          {scenes.map((scene) => (
            <option key={scene.id} value={scene.id}>
              {scene.metadata?.name ?? scene.id}
            </option>
          ))}
        </select>
      </label>
      <div className="dialog-actions">
        <button type="button" onClick={() => dialogRef.current?.close()}>
          Cancel
        </button>
        <button
          type="button"
          disabled={!somethingChosen}
          onClick={() => {
            if (lastOn) onConfirm({ kind: 'last_on' })
            else if (sceneId) onConfirm({ kind: 'scene', sceneId })
            dialogRef.current?.close()
          }}
        >
          Done
        </button>
      </div>
    </dialog>
  )
}
