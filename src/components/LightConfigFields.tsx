import { useEffect, useState, type FormEvent } from 'react'

interface LightConfigFieldsProps {
  initialFunction?: string
  initialPowerupPreset?: string
  onPickFunction?: (fn: string) => Promise<void>
  onPickPowerup: (powerup: Record<string, unknown>) => Promise<void>
  showFunction?: boolean
  presetValues?: readonly (typeof POWERUP_PRESETS)[number]['value'][]
  presetOverrides?: Partial<Record<(typeof POWERUP_PRESETS)[number]['value'], { label?: string; hint?: string }>>
  powerOnHint?: string
}

const FUNCTIONS = [
  { value: 'decorative', label: 'For decoration' },
  { value: 'functional', label: 'For tasks' },
  { value: 'mixed', label: 'Mixed' },
] as const

const POWERUP_PRESETS = [
  { value: 'safety', label: 'Default', hint: 'Warm white, full brightness' },
  { value: 'last_on_state', label: 'Last on', hint: 'Last used color and brightness' },
  { value: 'powerfail', label: 'Restore after power loss', hint: 'Stays off or turns back on' },
  { value: 'custom', label: 'Custom', hint: 'Choose color and brightness' },
] as const

export function LightConfigFields({
  initialFunction,
  initialPowerupPreset,
  onPickFunction,
  onPickPowerup,
  showFunction = true,
  presetValues,
  presetOverrides,
  powerOnHint,
}: LightConfigFieldsProps) {
  const [fn, setFn] = useState(initialFunction ?? 'mixed')
  const [powerupPreset, setPowerupPreset] = useState(initialPowerupPreset ?? 'safety')
  const presets = (presetValues ? POWERUP_PRESETS.filter((p) => presetValues.includes(p.value)) : POWERUP_PRESETS).map(
    (p) => ({ ...p, ...presetOverrides?.[p.value] }),
  )
  const [customOn, setCustomOn] = useState(true)
  const [customBrightness, setCustomBrightness] = useState(100)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- resyncing when the light this dialog is open for changes (or its data finishes loading) is intentional here
    setFn(initialFunction ?? 'mixed')
    // oxlint-disable-next-line react/set-state-in-effect
    setPowerupPreset(initialPowerupPreset ?? 'safety')
  }, [initialFunction, initialPowerupPreset])

  const runSave = async (fn: () => Promise<void>) => {
    setSaving(true)
    setError(null)
    try {
      await fn()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save')
    } finally {
      setSaving(false)
    }
  }

  const pickFunction = (value: string) => {
    setFn(value)
    void runSave(() => onPickFunction?.(value) ?? Promise.resolve())
  }

  const pickPowerupPreset = (value: (typeof POWERUP_PRESETS)[number]['value']) => {
    setPowerupPreset(value)
    if (value !== 'custom') {
      void runSave(() => onPickPowerup({ preset: value }))
    }
  }

  const submitCustomPowerup = (e: FormEvent) => {
    e.preventDefault()
    void runSave(() =>
      onPickPowerup({
        preset: 'custom',
        on: { mode: 'on', on: { on: customOn } },
        dimming: { mode: 'dimming', dimming: { brightness: customBrightness } },
      }),
    )
  }

  return (
    <>
      {showFunction && (
        <fieldset className="field">
          <legend>Function</legend>
          <p className="field-hint">
            What do you use this light for? Used when setting up a scene, to know which color to use
            for which light.
          </p>
          <select name="light-function" value={fn} onChange={(e) => pickFunction(e.target.value)}>
            {FUNCTIONS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
        </fieldset>
      )}

      <fieldset className="field">
        <legend>Power on</legend>
        <p className="field-hint">
          {powerOnHint ?? 'What should this light do when switched on at the wall, or after a power cut?'}
        </p>
        <div className="light-config-list">
          {presets.map((p) => (
            <label key={p.value} className="checkbox-row">
              <input
                type="radio"
                name="powerup-preset"
                checked={powerupPreset === p.value}
                onChange={() => pickPowerupPreset(p.value)}
              />
              <span>
                <strong>{p.label}</strong>
                <span className="field-hint light-config-option-hint">{p.hint}</span>
              </span>
            </label>
          ))}
        </div>

        {powerupPreset === 'custom' && (
          <form onSubmit={submitCustomPowerup} className="light-config-custom-powerup">
            <label className="checkbox-row">
              <input type="checkbox" name="light-config-custom-on" checked={customOn} onChange={(e) => setCustomOn(e.target.checked)} />
              On
            </label>
            <label className="field">
              <span>Brightness ({customBrightness}%)</span>
              <input
                type="range"
                name="light-config-custom-brightness"
                min={1}
                max={100}
                value={customBrightness}
                onChange={(e) => setCustomBrightness(Number(e.target.value))}
              />
            </label>
            <button type="submit" disabled={saving}>
              {saving ? 'Saving…' : 'Apply custom power-on state'}
            </button>
          </form>
        )}
      </fieldset>

      {error && (
        <p role="alert" className="field">
          {error}
        </p>
      )}
    </>
  )
}
