import jsQR from 'jsqr'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createWorker } from 'tesseract.js'
import {
  getNewLights,
  getNewSensors,
  searchForNewLights,
  searchForNewSensors,
  type BridgeSource,
} from '../lib/bridgeSource'
import { DEVICE_CATEGORIES, type CatalogEntity, type DeviceTypeOption } from '../lib/deviceCatalog'
import { RESET_METHODS } from '../lib/deviceReset'

interface AddDeviceFormProps {
  onClose: () => void
  source: BridgeSource
  onCreated: () => void
}

interface FoundLight {
  id: string
  name: string
}

type Step =
  | { kind: 'picker' }
  | { kind: 'menu' }
  | { kind: 'serial' }
  | { kind: 'qr' }
  | { kind: 'sensor-intro' }
  | { kind: 'searching' }
  | { kind: 'results'; lights: FoundLight[] }

const SCAN_DURATION_MS = 40_000
const POLL_INTERVAL_MS = 2_000
const MAX_SENSOR_ROUNDS = 3

export function AddDeviceForm({ onClose, source, onCreated }: AddDeviceFormProps) {
  const [step, setStep] = useState<Step>({ kind: 'picker' })
  const [selectedOption, setSelectedOption] = useState<DeviceTypeOption | null>(null)
  const [serial, setSerial] = useState('')
  const [serialPrefillNote, setSerialPrefillNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [zigbeeJoinWindowOpened, setZigbeeJoinWindowOpened] = useState<boolean | null>(null)
  const entity: CatalogEntity = selectedOption?.entity ?? 'light'
  const lastQrRawRef = useRef<string | null>(null)

  const chooseOption = (option: DeviceTypeOption) => {
    if (!option.entity) return
    setSelectedOption(option)
    setStep(option.entity === 'sensor' ? { kind: 'sensor-intro' } : { kind: 'menu' })
  }

  const backToPicker = () => setStep({ kind: 'picker' })
  const backToTypeMenu = () => setStep(entity === 'sensor' ? { kind: 'sensor-intro' } : { kind: 'menu' })

  const startSearch = async (deviceIds?: string[]) => {
    setError(null)
    try {
      const { zigbeeJoinWindowOpened } =
        entity === 'light' ? await searchForNewLights(source, deviceIds) : await searchForNewSensors(source)
      setZigbeeJoinWindowOpened(zigbeeJoinWindowOpened)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to start search'
      setError(lastQrRawRef.current ? `${message} (scanned: "${lastQrRawRef.current.slice(0, 120)}")` : message)
      backToTypeMenu()
      return
    }
    setStep({ kind: 'searching' })
  }

  return (
    <div className="add-device-form">
      {error && (
        <p role="alert" className="field">
          {error}
        </p>
      )}

      {step.kind === 'picker' && <DevicePicker onChoose={chooseOption} />}

      {step.kind === 'menu' && (
        <div className="add-light-menu">
          <button
            type="button"
            className="add-light-option"
            onClick={() => setStep({ kind: 'qr' })}
          >
            <span className="add-light-option-title">Scan QR code</span>
            <span className="add-light-option-hint">
              Easiest -- scan the code on the light or its box
            </span>
          </button>
          <button
            type="button"
            className="add-light-option"
            onClick={() => {
              setSerialPrefillNote(null)
              setStep({ kind: 'serial' })
            }}
          >
            <span className="add-light-option-title">Enter serial number or setup code</span>
            <span className="add-light-option-hint">
              Type the code printed on the light or its box -- the short 6-character one or the
              full ZigBee id both work
            </span>
          </button>
          <button type="button" className="add-light-option" onClick={() => void startSearch()}>
            <span className="add-light-option-title">Search for new lights</span>
            <span className="add-light-option-hint">
              Scans for any reset light nearby -- no code needed
            </span>
          </button>

          <ResetTips entity="light" />

          <div className="dialog-actions">
            <button type="button" onClick={backToPicker}>
              Back
            </button>
          </div>
        </div>
      )}

      {step.kind === 'sensor-intro' && (
        <div>
          <p className="field-hint">
            {selectedOption?.label ?? 'This device'} doesn't use a QR/serial code here -- put it
            in pairing mode first (insert its battery, or press its setup button), then start a
            scan.
          </p>

          <ResetTips entity="sensor" />

          <div className="dialog-actions">
            <button type="button" onClick={backToPicker}>
              Back
            </button>
            <button type="button" onClick={() => void startSearch()}>
              Start search
            </button>
          </div>
        </div>
      )}

      {step.kind === 'serial' && (
        <SerialForm
          serial={serial}
          prefillNote={serialPrefillNote}
          onSerialChange={(value) => {
            setSerialPrefillNote(null)
            setSerial(value)
          }}
          onBack={() => setStep({ kind: 'menu' })}
          onSubmit={() => {
            lastQrRawRef.current = null
            void startSearch([normalizeDeviceId(serial)])
          }}
        />
      )}

      {step.kind === 'qr' && (
        <QrScanStep
          onDetected={(rawText) => {
            const normalized = normalizeDeviceId(parseQrPayload(rawText))
            if (!normalized) {
              setError(
                /^https?:\/\//i.test(rawText.trim())
                  ? `That QR code just links to a Hue help page (${rawText.trim()}) -- not the device's own code. Some products print a second QR/code elsewhere in the box with the actual serial number; look for that one, or use "Enter serial number or setup code" if you can find it printed nearby.`
                  : `Couldn't find a usable code in what was scanned (raw: "${rawText.slice(0, 120)}"). Try "Enter serial number or setup code" instead.`,
              )
              setStep({ kind: 'menu' })
              return
            }
            setSerial(normalized)
            lastQrRawRef.current = rawText
            void startSearch([normalized])
          }}
          onOcrDetected={(rawText) => {
            const normalized = normalizeDeviceId(parseQrPayload(rawText))
            if (!normalized) {
              setError(
                `Couldn't find a matching code in what was read from the photo (recognized: "${rawText.replace(/\s+/g, ' ').trim().slice(0, 120)}"). Try "Enter serial number or setup code" instead.`,
              )
              setStep({ kind: 'menu' })
              return
            }
            setSerial(normalized)
            setSerialPrefillNote('Read from the photo -- double-check it matches the label before searching.')
            lastQrRawRef.current = null
            setStep({ kind: 'serial' })
          }}
          onBack={() => setStep({ kind: 'menu' })}
          onError={(message) => {
            setError(message)
            setStep({ kind: 'menu' })
          }}
        />
      )}

      {step.kind === 'searching' && (
        <SearchingStep
          source={source}
          entity={entity}
          zigbeeJoinWindowOpened={zigbeeJoinWindowOpened}
          onDone={(lights) => setStep({ kind: 'results', lights })}
        />
      )}

      {step.kind === 'results' && (
        <ResultsStep
          entity={entity}
          lights={step.lights}
          onDone={() => {
            onCreated()
            onClose()
          }}
          onRetry={backToTypeMenu}
        />
      )}
    </div>
  )
}

function DevicePicker({ onChoose }: { onChoose: (option: DeviceTypeOption) => void }) {
  return (
    <div>
      <div className="device-picker">
        {DEVICE_CATEGORIES.map((category) => (
          <div key={category.id} className="device-picker-category">
            <div className="device-picker-category-title">{category.label}</div>
            <div className="device-picker-grid">
              {category.options.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className="device-picker-tile"
                  disabled={!option.entity}
                  title={option.unsupportedReason}
                  onClick={() => onChoose(option)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function ResetTips({ entity }: { entity: CatalogEntity }) {
  return (
    <details className="reset-tips">
      <summary>Trouble finding your device? Reset tips</summary>
      <ul>
        {RESET_METHODS.map((method) => (
          <li key={method.id}>
            <strong>{method.title}</strong> {method.detail}{' '}
            {method.official ? '(Official Philips method.)' : '(Commonly reported, not from Philips’ own docs.)'}
          </li>
        ))}
        {entity === 'light' && (
          <li>
            Already reset? Try "Enter serial number or setup code" above directly -- for many
            lights, entering the code alone both resets and reconnects it in one step.
          </li>
        )}
        {entity === 'sensor' && (
          <li>
            First time pairing a battery sensor? If the search comes back empty (or the sensor's
            LED blinks red/green after being in pairing mode -- a known Zigbee-join-failure
            signal, not a HeyHue error), try holding it within about a meter of the bridge for
            this first pairing, then move it to its real spot afterward -- battery sensors
            sometimes can't complete their very first join from normal range.
          </li>
        )}
      </ul>
    </details>
  )
}

function SerialForm({
  serial,
  prefillNote,
  onSerialChange,
  onBack,
  onSubmit,
}: {
  serial: string
  prefillNote?: string | null
  onSerialChange: (value: string) => void
  onBack: () => void
  onSubmit: () => void
}) {
  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!serial.trim()) return
    onSubmit()
  }

  return (
    <form onSubmit={handleSubmit}>
      <label className="field">
        <span>Serial number or setup code</span>
        <input
          type="text"
          name="add-device-serial"
          value={serial}
          onChange={(e) => onSerialChange(e.target.value)}
          placeholder="e.g. ad029d or 0017880108ad029d"
          autoFocus
          required
        />
      </label>
      {prefillNote && (
        <p role="alert" className="field-hint">
          {prefillNote}
        </p>
      )}

      <div className="dialog-actions">
        <button type="button" onClick={onBack}>
          Back
        </button>
        <button type="submit" disabled={!serial.trim()}>
          Search
        </button>
      </div>
    </form>
  )
}

function parseQrPayload(raw: string): string {
  const trimmed = raw.trim()
  const exact = /\b[0-9A-Fa-f]{16}\b/.exec(trimmed)
  if (exact) return exact[0]
  const loose = /[0-9A-Fa-f]{6,}/.exec(trimmed)
  return loose ? loose[0] : trimmed
}

function normalizeDeviceId(raw: string): string {
  return raw.replace(/[^0-9A-Fa-f]/g, '').toLowerCase()
}

const SCAN_STUCK_HINT_MS = 5_000

const STABILITY_SAMPLE_STRIDE = 37
const STABILITY_THRESHOLD = 6

function sampleFrame(data: Uint8ClampedArray): Uint8Array {
  const stride = 4 * STABILITY_SAMPLE_STRIDE
  const samples = new Uint8Array(Math.ceil(data.length / stride))
  for (let i = 0, j = 0; i < data.length; i += stride, j++) samples[j] = data[i]
  return samples
}

function frameDelta(a: Uint8Array, b: Uint8Array): number {
  if (a.length !== b.length || a.length === 0) return Infinity
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i])
  return sum / a.length
}

function QrScanStep({
  onDetected,
  onOcrDetected,
  onBack,
  onError,
}: {
  onDetected: (rawText: string) => void
  onOcrDetected: (rawText: string) => void
  onBack: () => void
  onError: (message: string) => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [unsupported, setUnsupported] = useState(false)
  const [stuck, setStuck] = useState(false)
  const [steadying, setSteadying] = useState(false)
  const [ocrRunning, setOcrRunning] = useState(false)

  const tryOcr = async () => {
    const video = videoRef.current
    if (!video || video.readyState < video.HAVE_CURRENT_DATA || video.videoWidth === 0) return
    setOcrRunning(true)
    try {
      const canvas = document.createElement('canvas')
      canvas.width = video.videoWidth
      canvas.height = video.videoHeight
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Canvas unavailable')
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)

      const worker = await createWorker('eng')
      try {
        await worker.setParameters({ tessedit_char_whitelist: '0123456789ABCDEFabcdef' })
        const { data } = await worker.recognize(canvas)
        onOcrDetected(data.text)
      } finally {
        await worker.terminate()
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not read the photo')
    } finally {
      setOcrRunning(false)
    }
  }

  useEffect(() => {
    if (!navigator.mediaDevices?.getUserMedia) {
      // oxlint-disable-next-line react/set-state-in-effect -- feature-detecting camera access requires the effect's browser-API access
      setUnsupported(true)
      return
    }

    let cancelled = false
    let detected = false
    let stream: MediaStream | null = null
    let intervalId: ReturnType<typeof setInterval> | undefined
    const stuckTimeoutId = setTimeout(() => setStuck(true), SCAN_STUCK_HINT_MS)
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })

    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
      })
      .then((s) => {
        if (cancelled) {
          s.getTracks().forEach((track) => track.stop())
          return
        }
        stream = s
        const video = videoRef.current
        if (video) video.srcObject = s

        let previousSample: Uint8Array | null = null

        intervalId = setInterval(() => {
          if (detected || !ctx || !video || video.readyState < video.HAVE_CURRENT_DATA) return
          canvas.width = video.videoWidth
          canvas.height = video.videoHeight
          if (canvas.width === 0 || canvas.height === 0) return

          ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
          const frame = ctx.getImageData(0, 0, canvas.width, canvas.height)

          const sample = sampleFrame(frame.data)
          const stable = !previousSample || frameDelta(sample, previousSample) < STABILITY_THRESHOLD
          previousSample = sample
          // oxlint-disable-next-line react/set-state-in-effect -- this IS the effect's own interval callback, not a render-time state set
          setSteadying(!stable)
          if (!stable) return

          const code = jsQR(frame.data, frame.width, frame.height)
          if (code && code.data.trim() && !detected) {
            detected = true
            onDetected(code.data)
          }
        }, 300)
      })
      .catch(() => {
        if (!cancelled) onError('Camera access was denied or is unavailable.')
      })

    return () => {
      cancelled = true
      clearTimeout(stuckTimeoutId)
      if (intervalId) clearInterval(intervalId)
      stream?.getTracks().forEach((track) => track.stop())
    }
  }, [onDetected, onError])

  if (unsupported) {
    return (
      <div>
        <p className="field">
          Camera access isn't available in this browser. Enter the serial number instead.
        </p>
        <div className="dialog-actions">
          <button type="button" onClick={onBack}>
            Back
          </button>
        </div>
      </div>
    )
  }

  return (
    <div>
      <div className="qr-video-frame">
        {/* eslint-disable-next-line jsx-a11y/media-has-caption -- live camera preview, not prerecorded media */}
        <video ref={videoRef} autoPlay muted playsInline className="qr-video" />
        <div className="qr-video-reticle" aria-hidden="true" />
      </div>
      <p className="field-hint">
        {steadying
          ? 'Hold still for a moment -- waiting for the shake to settle before reading.'
          : stuck
            ? "Still looking -- fill the frame with the code, hold it flat and steady, and make sure it's well lit."
            : 'Point the camera at the QR code on the light or its box.'}
      </p>

      {stuck && (
        <p className="field-hint">
          QR not cooperating? Point the camera at the printed serial/setup code instead (usually
          right next to the QR code) and{' '}
          <button type="button" className="link-button" onClick={() => void tryOcr()} disabled={ocrRunning}>
            {ocrRunning ? 'reading…' : 'try reading it'}
          </button>
          .
        </p>
      )}

      <div className="dialog-actions">
        <button type="button" onClick={onBack}>
          Back
        </button>
      </div>
    </div>
  )
}

function SearchingStep({
  source,
  entity,
  zigbeeJoinWindowOpened,
  onDone,
}: {
  source: BridgeSource
  entity: CatalogEntity
  zigbeeJoinWindowOpened: boolean | null
  onDone: (lights: FoundLight[]) => void
}) {
  const [found, setFound] = useState<FoundLight[]>([])
  const [round, setRound] = useState(1)
  const [zigbeeJoinWindowOpenedThisRound, setZigbeeJoinWindowOpenedThisRound] = useState(zigbeeJoinWindowOpened)

  useEffect(() => {
    let cancelled = false
    let timeoutId: ReturnType<typeof setTimeout>
    let elapsedMs = 0
    let currentRound = 1
    let allFound: FoundLight[] = []

    const poll = async () => {
      if (cancelled) return
      let result: { lights: FoundLight[]; lastScan: string } | null = null
      try {
        result = await (entity === 'light' ? getNewLights(source) : getNewSensors(source))
      } catch {
      }
      if (cancelled) return
      if (result) {
        allFound = [...allFound, ...result.lights.filter((l) => !allFound.some((p) => p.id === l.id))]
        setFound(allFound)
      }

      elapsedMs += POLL_INTERVAL_MS
      if ((result && result.lastScan !== 'active') || elapsedMs >= SCAN_DURATION_MS) {
        if (entity === 'sensor' && currentRound < MAX_SENSOR_ROUNDS) {
          currentRound += 1
          elapsedMs = 0
          setRound(currentRound)
          const { zigbeeJoinWindowOpened: opened } = await searchForNewSensors(source)
          if (cancelled) return
          setZigbeeJoinWindowOpenedThisRound(opened)
          timeoutId = setTimeout(() => void poll(), POLL_INTERVAL_MS)
          return
        }
        onDone(allFound)
        return
      }
      timeoutId = setTimeout(() => void poll(), POLL_INTERVAL_MS)
    }

    timeoutId = setTimeout(() => void poll(), POLL_INTERVAL_MS)
    return () => {
      cancelled = true
      clearTimeout(timeoutId)
    }
  }, [source, entity, onDone])

  return (
    <div>
      <p role="status">
        {entity === 'light'
          ? 'Searching for new lights… this can take up to a minute.'
          : `Searching for new sensors & accessories… this can take a couple of minutes${
              round > 1 ? ` (round ${round} of ${MAX_SENSOR_ROUNDS})` : ''
            }.`}
      </p>
      {zigbeeJoinWindowOpenedThisRound === false && (
        <p className="field-hint">
          Note: an extra step that usually makes pairing more reliable didn't work this round (see the
          browser console for details) -- pairing may take longer or fail more often than usual this
          attempt.
        </p>
      )}
      {found.length > 0 && (
        <p className="field-hint">
          Found {found.length} so far -- still scanning in case more join, or finish now below.
        </p>
      )}
      <div className="dialog-actions">
        <button type="button" onClick={() => onDone(found)}>
          {found.length > 0 ? 'Done' : 'Cancel'}
        </button>
      </div>
    </div>
  )
}

function ResultsStep({
  entity,
  lights,
  onDone,
  onRetry,
}: {
  entity: CatalogEntity
  lights: FoundLight[]
  onDone: () => void
  onRetry: () => void
}) {
  const noun = entity === 'light' ? 'light' : 'sensor or accessory'
  const nounPlural = entity === 'light' ? 'lights' : 'sensors/accessories'

  return (
    <div>
      {lights.length === 0 ? (
        <p>
          {entity === 'light'
            ? 'No new lights found. Make sure the light is powered on, reset, and in range, then try again.'
            : 'No new sensors or accessories found. Make sure it’s in pairing mode (battery in / setup button pressed) and in range, then try again.'}
        </p>
      ) : (
        <>
          <p>
            Found {lights.length} new {lights.length === 1 ? noun : nounPlural}:
          </p>
          <ul className="add-light-results">
            {lights.map((light) => (
              <li key={light.id}>{light.name}</li>
            ))}
          </ul>
        </>
      )}

      <div className="dialog-actions">
        {lights.length === 0 && (
          <button type="button" onClick={onRetry}>
            Try again
          </button>
        )}
        <button type="button" onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  )
}
