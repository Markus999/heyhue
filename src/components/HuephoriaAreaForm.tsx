import { useState, type FormEvent } from 'react'
import { MAX_ENTERTAINMENT_LIGHTS, type LightPlacementData } from '../lib/entertainmentPlacement'
import type { HuephoriaAreaType, NewHuephoriaArea } from '../lib/huephoriaArea'
import { LightPositionPicker, type SegmentMode } from './LightPositionPicker'

const AREA_TYPE_HINTS: Record<HuephoriaAreaType, string> = {
  music: 'For racks that react to sound. You pick the browser tab to listen to next.',
  other: 'For racks that need no sound, such as Color fade or Fixed color.',
}

export function HuephoriaAreaForm({
  placementData,
  onCreate,
}: {
  placementData: LightPlacementData | null
  onCreate: (area: NewHuephoriaArea) => Promise<void>
}) {
  const [areaType, setAreaType] = useState<HuephoriaAreaType>('music')
  const [selectedLightIds, setSelectedLightIds] = useState<string[]>([])
  const [segmentModes, setSegmentModes] = useState<Record<string, SegmentMode>>({})
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const toggleLight = (lightId: string) => {
    setSelectedLightIds((prev) => (prev.includes(lightId) ? prev.filter((id) => id !== lightId) : [...prev, lightId]))
  }

  const lightIdsWithMode = (mode: SegmentMode) => selectedLightIds.filter((id) => segmentModes[id] === mode)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setError(null)
    try {
      await onCreate({
        type: areaType,
        lightIds: selectedLightIds,
        splitLightIds: lightIdsWithMode('streaming'),
        restGradientLightIds: lightIdsWithMode('rest'),
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create the entertainment area.')
      setSubmitting(false)
    }
  }

  return (
    <form className="entertainment-area-form" onSubmit={handleSubmit}>
      <p className="field-hint">
        Huephoria needs an entertainment area of type "Music" or "Other" with at least one light. There is none yet, so
        create one here.
      </p>

      <label className="field">
        <span>Type</span>
        <select name="huephoria-area-type" value={areaType} onChange={(e) => setAreaType(e.target.value as HuephoriaAreaType)}>
          <option value="music">Music</option>
          <option value="other">Other</option>
        </select>
        <span className="field-hint">{AREA_TYPE_HINTS[areaType]}</span>
      </label>

      <fieldset className="field">
        <legend>Lights</legend>
        {placementData ? (
          <LightPositionPicker
            options={placementData.lights}
            placementData={placementData}
            selectedLightIds={selectedLightIds}
            splitLightIds={new Set(lightIdsWithMode('streaming'))}
            restGradientLightIds={new Set(lightIdsWithMode('rest'))}
            onToggle={toggleLight}
            onSetSegmentMode={(lightId, mode) => setSegmentModes((prev) => ({ ...prev, [lightId]: mode }))}
          />
        ) : (
          <p role="status">Loading lights…</p>
        )}
      </fieldset>

      {error && (
        <p role="alert" className="field">
          {error}
        </p>
      )}

      <div className="dialog-actions">
        <button
          type="submit"
          disabled={submitting || selectedLightIds.length === 0 || selectedLightIds.length > MAX_ENTERTAINMENT_LIGHTS}
        >
          {submitting ? 'Creating…' : 'Create'}
        </button>
      </div>
    </form>
  )
}
