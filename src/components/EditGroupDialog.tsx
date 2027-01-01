import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import { groupTypeUsesClass, type GroupType } from '../api/hueBridge'
import { activateGroupScene, deleteGroup, updateGroupDetails, type BridgeSource } from '../lib/bridgeSource'
import { releaseLightsForChange, resolveV1GroupForRelease } from '../lib/releaseLights'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'
import { sceneOptionsFor } from '../lib/groupScenes'
import { GROUP_TYPE_LABELS, ROOM_CLASSES } from '../lib/groupTypes'
import { type LightOption } from './AddGroupDialog'

interface EditGroupDialogProps {
  groupId: string
  initialName: string
  initialType: string
  initialClass?: string
  initialLightIds: string[]
  initialSceneId: string | null
  lights: LightOption[]
  scenes: Record<string, { name?: string }>
  source: BridgeSource
  onSaved: () => void
  onDeleted: () => void
  onClose: () => void
}

export function EditGroupDialog({
  groupId,
  initialName,
  initialType,
  initialClass,
  initialLightIds,
  initialSceneId,
  lights,
  scenes,
  source,
  onSaved,
  onDeleted,
  onClose,
}: EditGroupDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState(initialName)
  const [groupClass, setGroupClass] = useState(initialClass ?? ROOM_CLASSES[0])
  const [selectedLights, setSelectedLights] = useState<string[]>(initialLightIds)
  const [sceneId, setSceneId] = useState(initialSceneId ?? '')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const sceneOptions = sceneOptionsFor(scenes)
  const usesClass = groupTypeUsesClass(initialType as GroupType)

  useEffect(() => {
    dialogRef.current?.showModal()
  }, [])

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

  const toggleLight = (id: string) => {
    setSelectedLights((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return

    setSubmitting(true)
    setError(null)
    try {
      await updateGroupDetails(source, groupId, {
        name: trimmed,
        lights: selectedLights,
        ...(usesClass ? { class: groupClass } : {}),
      })
      if (sceneId && sceneId !== initialSceneId) {
        const release = await resolveV1GroupForRelease(source, groupId, selectedLights)
        await releaseLightsForChange(source, release.lightIds, { targetId: release.targetId })
        await activateGroupScene(source, groupId, sceneId)
      }
      await new Promise((resolve) => setTimeout(resolve, 400))
      onSaved()
      dialogRef.current?.close()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save group')
    } finally {
      setSubmitting(false)
    }
  }

  const handleDelete = async () => {
    if (!window.confirm(`Delete "${initialName}"? This cannot be undone.`)) return

    setSubmitting(true)
    setError(null)
    try {
      await deleteGroup(source, groupId)
      await new Promise((resolve) => setTimeout(resolve, 400))
      onDeleted()
      dialogRef.current?.close()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete')
      setSubmitting(false)
    }
  }

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <form onSubmit={handleSubmit}>
        <h3>Edit group</h3>

        <label className="field">
          <span>Name</span>
          <input type="text" name="edit-group-name" value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
        </label>

        <label className="field">
          <span>Type</span>
          <select name="edit-group-type" value={initialType} disabled>
            <option value={initialType}>
              {GROUP_TYPE_LABELS[initialType as GroupType] ?? initialType}
            </option>
          </select>
        </label>
        <p className="field-hint">Type can't be changed after a group is created.</p>

        {usesClass && (
          <label className="field">
            <span>Class</span>
            <select name="edit-group-class" value={groupClass} onChange={(e) => setGroupClass(e.target.value)}>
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
                    name={`edit-group-light-${light.id}`}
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
          <select name="edit-group-scene" value={sceneId} onChange={(e) => setSceneId(e.target.value)}>
            <option value="">— None —</option>
            {sceneOptions.map((scene) => (
              <option key={scene.id} value={scene.id}>
                {scene.name}
              </option>
            ))}
          </select>
        </label>
        <p className="field-hint">Applied to the group's lights when saved, if changed.</p>

        {error && (
          <p role="alert" className="field">
            {error}
          </p>
        )}

        <div className="dialog-actions">
          <button type="button" className="button-danger" onClick={() => void handleDelete()} disabled={submitting}>
            Delete
          </button>
          <button type="button" onClick={() => dialogRef.current?.close()} disabled={submitting}>
            Cancel
          </button>
          <button type="submit" disabled={submitting || !name.trim()}>
            {submitting ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
