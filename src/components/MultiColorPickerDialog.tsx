import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { isOutsideDialogClick } from '../lib/dialogOutsideClick'
import { ColorModePicker, type RgbColor } from './ColorModePicker'
import { rgbToCss } from '../lib/sceneColor'

export function MultiColorPickerDialog({
  label,
  colors,
  onChange,
  onClose,
  max,
}: {
  label: string
  colors: RgbColor[]
  onChange: (colors: RgbColor[]) => void
  onClose: () => void
  max: number
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [localColors, setLocalColors] = useState<RgbColor[]>(colors)
  const [editingIndex, setEditingIndex] = useState<number | null>(null)
  const [pending, setPending] = useState<RgbColor>(colors[colors.length - 1] ?? { r: 255, g: 255, b: 255 })
  const localColorsRef = useRef(localColors)
  useEffect(() => {
    localColorsRef.current = localColors
  }, [localColors])

  useEffect(() => {
    dialogRef.current?.showModal()
  }, [])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const onDialogClose = () => {
      onChange(localColorsRef.current)
      onClose()
    }
    dialog.addEventListener('close', onDialogClose)
    return () => dialog.removeEventListener('close', onDialogClose)
  }, [onChange, onClose])

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current
    if (dialog && isOutsideDialogClick(dialog, e)) dialog.close()
  }

  const activeColor = editingIndex !== null ? (localColors[editingIndex] ?? pending) : pending

  const handleWheelChange = (color: RgbColor) => {
    if (editingIndex !== null) {
      setLocalColors((prev) => prev.map((c, i) => (i === editingIndex ? color : c)))
    } else {
      setPending(color)
    }
  }

  const handleWheelCommit = (color: RgbColor) => {
    if (editingIndex !== null) return
    if (localColors.length >= max) return
    setLocalColors((prev) => [...prev, color])
  }

  return (
    <dialog ref={dialogRef} className="form-dialog" onClick={handleBackdropClick}>
      <h3>{label}</h3>
      <ColorModePicker color={activeColor} onChange={handleWheelChange} onCommit={handleWheelCommit} />
      <div className="multi-color-swatches">
        {localColors.map((c, i) => (
          <div key={i} className={`multi-color-swatch-chip${editingIndex === i ? ' active' : ''}`}>
            <button
              type="button"
              className="multi-color-swatch"
              style={{ background: rgbToCss([c.r, c.g, c.b]) }}
              aria-label={`Edit color ${i + 1}`}
              onClick={() => setEditingIndex(editingIndex === i ? null : i)}
            />
            <button
              type="button"
              className="multi-color-swatch-remove"
              aria-label={`Remove color ${i + 1}`}
              onClick={() => {
                setLocalColors((prev) => prev.filter((_, j) => j !== i))
                if (editingIndex === i) setEditingIndex(null)
                else if (editingIndex !== null && i < editingIndex) setEditingIndex(editingIndex - 1)
              }}
            >
              ✕
            </button>
          </div>
        ))}
        {localColors.length < max && (
          <button
            type="button"
            className={`multi-color-swatch-chip multi-color-swatch-add${editingIndex === null ? ' active' : ''}`}
            aria-label="Add a new color"
            onClick={() => setEditingIndex(null)}
          >
            +
          </button>
        )}
      </div>
      <div className="dialog-actions">
        <button type="button" onClick={() => dialogRef.current?.close()}>
          Done
        </button>
      </div>
    </dialog>
  )
}
