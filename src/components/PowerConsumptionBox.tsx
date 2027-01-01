import { useEffect, useState } from 'react'
import { addManualPowerEntry, deleteManualPowerEntry, listManualPowerEntries, type ManualPowerEntry } from '../api/huePowerEntries'
import { bridgeWattage, estimatePower, estimateTotalKWh, manualEntriesKWh, type V1Light } from '../lib/powerEstimate'
import { DataBox } from './DataBox'

interface PowerConsumptionBoxProps {
  lights: Record<string, unknown> | undefined
  bridgeModelId: string | undefined
}

export function PowerConsumptionBox({ lights, bridgeModelId }: PowerConsumptionBoxProps) {
  const [manualEntries, setManualEntries] = useState<ManualPowerEntry[]>([])
  const [addOpen, setAddOpen] = useState(false)
  const [addName, setAddName] = useState('')
  const [addWatts, setAddWatts] = useState('')
  const [addError, setAddError] = useState<string | null>(null)

  const refetchManualEntries = () => void listManualPowerEntries().then(setManualEntries)
  useEffect(refetchManualEntries, [])

  if (!lights) return null

  const typedLights = lights as Record<string, V1Light>
  const entries = Object.entries(typedLights)
    .map(([id, light]) => ({ id, light, power: estimatePower(light) }))
    .filter(({ power }) => power.on)
    .sort((a, b) => b.power.watts - a.power.watts)

  const bridgeWatts = bridgeWattage(bridgeModelId)
  const totalKWh = estimateTotalKWh(typedLights) + manualEntriesKWh(manualEntries) + bridgeWatts / 1000

  const handleAddSubmit = async () => {
    const watts = Number(addWatts)
    if (!addName.trim()) return setAddError('Name is required.')
    if (!Number.isFinite(watts) || watts < 0) return setAddError('Watts needs to be a number >= 0.')
    setAddError(null)
    await addManualPowerEntry(addName.trim(), watts)
    refetchManualEntries()
    setAddName('')
    setAddWatts('')
    setAddOpen(false)
  }

  return (
    <DataBox title="Power consumption" value={entries} hideHeader className="power-box">
      <div className="power-total">
        <span className="power-total-value">{totalKWh.toFixed(3)}</span>
        <span className="power-total-unit">kWh*</span>
      </div>

      <div className="power-list">
        <div className="power-item">
          <span className="power-item-name">Hue Bridge</span>
          <span className="power-item-watts">{bridgeWatts.toFixed(1)} W</span>
        </div>
        {entries.map(({ id, light, power }) => (
          <div key={id} className="power-item">
            <span className="power-item-name">{light.name ?? `Light ${id}`}</span>
            <span className="power-item-watts">
              {power.ratedWatts === null ? 'unknown' : `${power.watts.toFixed(1)} W`}
            </span>
          </div>
        ))}
        {manualEntries.map((entry) => (
          <div key={entry.id} className="power-item power-item-manual">
            <span className="power-item-name">{entry.name}</span>
            <span className="power-item-watts">
              {entry.watts.toFixed(1)} W
              <button
                type="button"
                className="power-item-remove"
                aria-label={`Remove ${entry.name}`}
                title="Remove this manually added entry"
                onClick={() => void deleteManualPowerEntry(entry.id).then(refetchManualEntries)}
              >
                ×
              </button>
            </span>
          </div>
        ))}
        {entries.length === 0 && manualEntries.length === 0 && <p className="entry-notice entry-notice-neutral">Nothing switched on.</p>}
      </div>

      {addOpen ? (
        <div className="power-add-form">
          <input
            type="text"
            name="power-manual-entry-name"
            placeholder="Name (e.g. Mini-PC server)"
            value={addName}
            onChange={(e) => setAddName(e.target.value)}
            autoFocus
          />
          <input
            type="number"
            name="power-manual-entry-watts"
            placeholder="Watts"
            min={0}
            step={0.1}
            value={addWatts}
            onChange={(e) => setAddWatts(e.target.value)}
          />
          <div className="power-add-form-actions">
            <button
              type="button"
              onClick={() => {
                setAddOpen(false)
                setAddError(null)
              }}
            >
              Cancel
            </button>
            <button type="button" onClick={() => void handleAddSubmit()}>
              Add
            </button>
          </div>
          {addError && (
            <p role="alert" className="field">
              {addError}
            </p>
          )}
        </div>
      ) : (
        <button type="button" className="power-add-button" onClick={() => setAddOpen(true)}>
          + Add manual entry
        </button>
      )}
    </DataBox>
  )
}
