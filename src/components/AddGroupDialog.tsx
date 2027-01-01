import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import { CREATABLE_GROUP_TYPES, groupTypeUsesClass, type GroupType } from '../api/hueBridge'
import { activateGroupScene, createGroup, type BridgeSource } from '../lib/bridgeSource'
import { releaseLightsForChange, resolveV1GroupForRelease } from '../lib/releaseLights'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'
import { sceneOptionsFor } from '../lib/groupScenes'
import { GROUP_TYPE_LABELS, ROOM_CLASSES } from '../lib/groupTypes'

export interface LightOption {
  id: string
  name: string
}

interface AddGroupDialogProps {
  open: boolean
  onClose: () => void
  lights: LightOption[]
  scenes: Record<string, { name?: string }>
  source: BridgeSource
  onCreated: () => void
}

export function AddGroupDialog({ open, onClose, lights, scenes, source, onCreated }: AddGroupDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState('')
  const [groupType, setGroupType] = useState<GroupType>('Room')
  const [groupClass, setGroupClass] = useState<string>(ROOM_CLASSES[0])
  const [selectedLights, setSelectedLights] = useState<string[]>([])
  const [sceneId, setSceneId] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const sceneOptions = sceneOptionsFor(scenes)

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

  useEffect(() => {
    if (open) {
      // oxlint-disable-next-line react/set-state-in-effect -- resetting the form each time the dialog opens is intentional here
      setName('')
      setGroupType('Room')
      setGroupClass(ROOM_CLASSES[0])
      setSelectedLights([])
      setSceneId('')
      setError(null)
    }
  }, [open])

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) dialog.close()
  }

  const toggleLight = (id: string) => {
    setSelectedLights((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return

    setSubmitting(true)
    setError(null)
    try {
      const newGroupId = await createGroup(source, {
        name: trimmed,
        lights: selectedLights,
        type: groupType,
        ...(groupTypeUsesClass(groupType) ? { class: groupClass } : {}),
      })
      if (sceneId) {
        const release = await resolveV1GroupForRelease(source, newGroupId, selectedLights)
        await releaseLightsForChange(source, release.lightIds, { targetId: release.targetId })
        await activateGroupScene(source, newGroupId, sceneId)
      }
      onCreated()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create group')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <form onSubmit={handleSubmit}>
        <h3>New group</h3>

        <label className="field">
          <span>Name</span>
          <input
            type="text"
            name="add-group-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Living room"
            required
          />
        </label>

        <label className="field">
          <span>Type</span>
          <select name="add-group-type" value={groupType} onChange={(e) => setGroupType(e.target.value as GroupType)}>
            {CREATABLE_GROUP_TYPES.map((type) => (
              <option key={type} value={type}>
                {GROUP_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </label>
        <p className="field-hint">
          Rooms are exclusive (a light can only be in one); Zones and Light groups aren't --
          the same light can belong to several. Entertainment areas normally need extra
          per-light position/streaming setup this form doesn't collect.
        </p>

        {groupTypeUsesClass(groupType) && (
          <label className="field">
            <span>Class</span>
            <select name="add-group-class" value={groupClass} onChange={(e) => setGroupClass(e.target.value)}>
              {ROOM_CLASSES.map((roomClass) => (
                <option key={roomClass} value={roomClass}>
                  {roomClass}
                </option>
              ))}
            </select>
          </label>
        )}

        <fieldset className="field">
          <legend>Lights</legend>
          {lights.length === 0 ? (
            <p>No lights available.</p>
          ) : (
            <div className="light-checkboxes">
              {lights.map((light) => (
                <label key={light.id} className="checkbox-row">
                  <input
                    type="checkbox"
                    name={`add-group-light-${light.id}`}
                    checked={selectedLights.includes(light.id)}
                    onChange={() => toggleLight(light.id)}
                  />
                  {light.name}
                </label>
              ))}
            </div>
          )}
        </fieldset>

        <label className="field">
          <span>Scene</span>
          <select name="add-group-scene" value={sceneId} onChange={(e) => setSceneId(e.target.value)}>
            <option value="">— None —</option>
            {sceneOptions.map((scene) => (
              <option key={scene.id} value={scene.id}>
                {scene.name}
              </option>
            ))}
          </select>
        </label>
        <p className="field-hint">Applied to the group's lights right after it's created.</p>

        {error && (
          <p role="alert" className="field">
            {error}
          </p>
        )}

        <div className="dialog-actions">
          <button type="button" onClick={onClose} disabled={submitting}>
            Cancel
          </button>
          <button type="submit" disabled={submitting || !name.trim()}>
            {submitting ? 'Creating…' : 'Create group'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
