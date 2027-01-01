import { useState } from 'react'
import { ColorModePicker } from './ColorModePicker'
import { rgbToCss } from '../lib/sceneColor'
import type { ColorStop } from '../lib/sceneEffects'

interface ColorStopListEditorProps {
  colors: ColorStop[]
  onUpdate: (index: number, patch: Partial<ColorStop>) => void
  onAdd: () => void
  onRemove: (index: number) => void
  minColors?: number
}

export function ColorStopListEditor({ colors, onUpdate, onAdd, onRemove, minColors = 1 }: ColorStopListEditorProps) {
  const [selected, setSelected] = useState<number | null>(null)
  const selectedStop = selected !== null ? colors[selected] : undefined

  const handleAdd = () => {
    const newIndex = colors.length
    onAdd()
    setSelected(newIndex)
  }

  const handleRemove = (index: number) => {
    onRemove(index)
    setSelected((prev) => {
      if (prev === null || prev === index) return null
      return prev > index ? prev - 1 : prev
    })
  }

  return (
    <div className="color-stop-list">
      <div className="color-stop-swatches">
        <button type="button" className="color-stop-add" aria-label="Add color" data-help-key="color-stop-list-add" onClick={handleAdd}>
          +
        </button>
        {colors.map((stop, i) => (
          <button
            key={i}
            type="button"
            className={`color-stop-swatch${selected === i ? ' active' : ''}`}
            style={{ background: rgbToCss([stop.color.r, stop.color.g, stop.color.b]) }}
            aria-label={`Edit color ${i + 1}`}
            data-help-key="color-stop-list-swatch"
            onClick={() => setSelected((prev) => (prev === i ? null : i))}
          />
        ))}
      </div>

      {selectedStop && selected !== null && (
        <div className="color-stop-detail">
          <ColorModePicker
            color={selectedStop.color}
            onChange={(color) => onUpdate(selected, { color })}
            trailingTabContent={
              colors.length > minColors ? (
                <button type="button" className="icon-button" title="Remove this color" aria-label="Remove this color" onClick={() => handleRemove(selected)}>
                  ✕
                </button>
              ) : undefined
            }
          />
          <label className="field">
            <span>Brightness ({selectedStop.brightness}%)</span>
            <input
              type="range"
              name="color-stop-list-brightness"
              min={0}
              max={100}
              value={selectedStop.brightness}
              onChange={(e) => onUpdate(selected, { brightness: Number(e.target.value) })}
            />
          </label>
        </div>
      )}
    </div>
  )
}
