import { useEffect, useRef, type MouseEvent } from 'react'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'
import { DEVICE_CATEGORIES, DEVICE_CATEGORY_LABELS, type DeviceCategory } from '../lib/deviceCategory'

interface ViewOptionsDialogProps {
  open: boolean
  hiddenCategories: Set<DeviceCategory>
  onToggleCategory: (category: DeviceCategory) => void
  hideWalls: boolean
  onToggleWalls: () => void
  hideFixtures: boolean
  onToggleFixtures: () => void
  hideRoomNames: boolean
  onToggleRoomNames: () => void
  hideTemperature: boolean
  onToggleTemperature: () => void
  onClose: () => void
}

const VIEW_OPTIONS_CATEGORIES = DEVICE_CATEGORIES.filter((c) => c !== 'bridges')

export function ViewOptionsDialog({
  open,
  hiddenCategories,
  onToggleCategory,
  hideWalls,
  onToggleWalls,
  hideFixtures,
  onToggleFixtures,
  hideRoomNames,
  onToggleRoomNames,
  hideTemperature,
  onToggleTemperature,
  onClose,
}: ViewOptionsDialogProps) {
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
      <h3>View options</h3>
      <p className="field-hint">
        Hide whatever this display doesn't need -- each row is remembered for this browser/device only, so a
        wall-mounted display can show less than your own.
      </p>

      {VIEW_OPTIONS_CATEGORIES.map((category) => (
        <div className="settings-row" key={category}>
          <label className="checkbox-row">
            <input
              type="checkbox"
              name={`view-options-category-${category}`}
              checked={!hiddenCategories.has(category)}
              onChange={() => onToggleCategory(category)}
            />
            {DEVICE_CATEGORY_LABELS[category]}
          </label>
        </div>
      ))}

      <div className="settings-row">
        <label className="checkbox-row">
          <input type="checkbox" name="view-options-fixtures" checked={!hideFixtures} onChange={onToggleFixtures} />
          Fixtures
        </label>
      </div>

      <div className="settings-row">
        <label className="checkbox-row">
          <input type="checkbox" name="view-options-room-names" checked={!hideRoomNames} onChange={onToggleRoomNames} />
          Room names
        </label>
      </div>

      <div className="settings-row">
        <label className="checkbox-row">
          <input type="checkbox" name="view-options-temperature" checked={!hideTemperature} onChange={onToggleTemperature} />
          Temperature
        </label>
      </div>

      <div className="settings-row">
        <label className="checkbox-row">
          <input type="checkbox" name="view-options-walls" checked={!hideWalls} onChange={onToggleWalls} />
          Room walls (3D view)
        </label>
      </div>

      <div className="dialog-actions">
        <button type="button" onClick={() => dialogRef.current?.close()}>
          Done
        </button>
      </div>
    </dialog>
  )
}
