import { useEffect, useState, type FormEvent } from 'react'
import { dumpToFile } from '../api/hueBridge'
import { SERVER_URL } from '../api/hueRemote'
import { getV1Resource, getV2Resource, type BridgeSource, type HueV1Method, type HueV2Method } from '../lib/bridgeSource'
import { loadApiSandboxTab, saveApiSandboxTab } from '../lib/storage'
import { DataBox } from './DataBox'

const V2_RESOURCE_TYPES = [
  'behavior_instance',
  'behavior_script',
  'behavior_script_formula',
  'bell_button',
  'bridge',
  'bridge_home',
  'button',
  'camera_motion',
  'clip',
  'contact',
  'convenience_area_motion',
  'device',
  'device_power',
  'device_software_update',
  'entertainment',
  'entertainment_configuration',
  'geofence_client',
  'geolocation',
  'grouped_light',
  'grouped_light_level',
  'grouped_motion',
  'homekit',
  'light',
  'light_level',
  'matter',
  'matter_fabric',
  'motion',
  'motion_area_candidate',
  'motion_area_configuration',
  'power_output_configuration',
  'relative_rotary',
  'room',
  'scene',
  'security_area_motion',
  'service_group',
  'smart_scene',
  'speaker',
  'switch_input_configuration',
  'tamper',
  'temperature',
  'wifi_connectivity',
  'zgp_connectivity',
  'zigbee_connectivity',
  'zigbee_device_discovery',
  'zone',
] as const

type V2ResourceType = (typeof V2_RESOURCE_TYPES)[number]

const ALL_RESOURCES = ''
type V2Selection = V2ResourceType | typeof ALL_RESOURCES

const V2_RESOURCE_DESCRIPTIONS: Record<V2Selection, string> = {
  [ALL_RESOURCES]: "Every resource on the bridge at once -- the same payload /clip/v2/resource itself returns.",
  light: 'A single light service -- on/off, brightness, color. One per light-capable device.',
  scene:
    'A saved set of per-light states for a room/zone, recallable as a whole. See its own actions array for exactly which lights it touches and how.',
  room: 'A physical room -- groups devices, each device in exactly one room.',
  zone: "A looser grouping of services (lights, sensors, ...) that can span multiple rooms, or overlap -- not tied to physical rooms the way room is.",
  bridge_home: "The bridge's own top-level container, grouping every room plus any device not assigned to one.",
  grouped_light: "A room/zone's combined on/off + brightness switch -- not a general multi-light API, just this one room/zone's own assigned lights.",
  device: 'A physical paired device and its own metadata (name, model, firmware) -- the bridge device itself can never be deleted.',
  bridge: "The bridge's own resource -- id, swversion, and little else.",
  device_software_update: 'Whether a device has a firmware update available and its install state.',
  device_power: 'Battery level/state for a battery-powered device.',
  zigbee_connectivity: "A device's own Zigbee mesh connection status.",
  zgp_connectivity: 'Connection status for a Zigbee Green Power device (most tap switches -- no battery, no mesh join in the usual sense).',
  zigbee_device_discovery: "The bridge's own pairing/commissioning scan for new Zigbee devices.",
  motion: 'A motion sensor service -- the usual PIR-based kind most Hue motion sensors use.',
  service_group:
    'Aggregates several of the same service type (e.g. several motion services) into one combined "grouped_X" reading -- see grouped_motion/grouped_light_level below.',
  grouped_motion: 'The combined motion reading for a service_group whose children are motion services.',
  grouped_light_level: 'The combined light-level reading for a service_group whose children are light_level services.',
  camera_motion: 'Motion detection from a camera-equipped device, as opposed to a plain PIR motion sensor.',
  temperature: "A device's own temperature reading (most motion sensors double as a room thermometer).",
  light_level: "A device's own ambient light-level reading, used for Daylight-sensing behavior.",
  button: "One physical button's own last-press state and event.",
  bell_button: 'Like button, for a doorbell-style device.',
  relative_rotary: "A rotary dial's (e.g. Tap Dial) own last-turn direction/amount.",
  switch_input_configuration: "A switch's own configurable input mode (e.g. how many distinct presses/holds it reports).",
  power_output_configuration: "A smart plug's own configurable power-on behavior mode.",
  behavior_script: 'A catalog of firmware-embedded automation script types the bridge can instantiate (undocumented request/response shape).',
  behavior_script_formula:
    'User-authored automation scripts (as opposed to the firmware-embedded ones in behavior_script) -- creation is bridge-restricted in practice.',
  behavior_instance:
    'One configured instance of a behavior_script (or _formula) -- e.g. a switch button\'s actual configured behavior. Deleting one deletes the formula it references too, and vice versa.',
  geofence_client: "A phone/app registered for the bridge's own geofencing (arriving/leaving home detection).",
  geolocation: "The bridge's own configured home location -- only ever seen exposing a daily sunset time, no sunrise.",
  entertainment_configuration: 'A configured Entertainment Area -- which lights, in what layout, for low-latency streaming (games, sync box, music sync).',
  entertainment: "A single light's own streaming-capable channel within an entertainment_configuration.",
  homekit: 'The bridge\'s own Apple HomeKit bridging status.',
  matter: "The bridge's own Matter fabric/commissioning status.",
  matter_fabric: 'One Matter fabric (ecosystem, e.g. a specific Google/Apple/Amazon hub) the bridge has joined.',
  smart_scene: '"Scene for the whole day" -- a container of multiple scheduled scene changes across a day, optionally sun-anchored per slot.',
  contact: 'A generic open/closed sensor reading -- not necessarily a physical door/window contact switch.',
  tamper: "A device's own tamper-detection state, for devices capable of reporting it.",
  motion_area_configuration: 'Configuration for mesh-based (not single-sensor) motion coverage across an area -- see motion_area_candidate.',
  motion_area_candidate: 'Undocumented, real, and shipped: mesh-based Zigbee RF motion detection candidates for an area.',
  convenience_area_motion: 'An area-level motion reading meant for convenience automations (e.g. lighting), not security.',
  security_area_motion: 'An area-level motion reading meant for security use (intrusion-style), distinct from convenience_area_motion.',
  speaker: 'A speaker-equipped device (e.g. a Hue Play HDMI Sync Box) and its own service state.',
  clip: "The bridge's own self-description of every resource type its firmware knows about -- not fully trustworthy for what it lists as available.",
  wifi_connectivity: "A device's own Wi-Fi connection status, for Wi-Fi-connected (not Zigbee) devices.",
}

const CREATABLE = new Set<V2ResourceType>([
  'behavior_instance',
  'behavior_script_formula',
  'entertainment_configuration',
  'geofence_client',
  'motion_area_configuration',
  'room',
  'scene',
  'service_group',
  'smart_scene',
  'zone',
])

const NOT_UPDATABLE = new Set<V2ResourceType>(['behavior_script', 'behavior_script_formula', 'bridge_home', 'matter_fabric'])

const DELETABLE = new Set<V2ResourceType>([...CREATABLE, 'device', 'matter_fabric'])

function verbsFor(resource: V2Selection): HueV2Method[] {
  if (resource === ALL_RESOURCES) return ['GET']
  const verbs: HueV2Method[] = ['GET']
  if (CREATABLE.has(resource)) verbs.push('POST')
  if (!NOT_UPDATABLE.has(resource)) verbs.push('PUT')
  if (DELETABLE.has(resource)) verbs.push('DELETE')
  return verbs
}

const METHOD_BADGE_CLASS: Record<HueV2Method, string> = {
  GET: 'method-badge-get',
  POST: 'method-badge-post',
  PUT: 'method-badge-put',
  DELETE: 'method-badge-delete',
}

const ID_CAPABLE_METHODS = new Set<HueV2Method>(['GET', 'PUT', 'DELETE'])
const ID_REQUIRED_METHODS = new Set<HueV2Method>(['PUT', 'DELETE'])
const BODY_METHODS = new Set<HueV2Method>(['PUT', 'POST'])

const V1_RESOURCES = [
  'lights',
  'groups',
  'scenes',
  'sensors',
  'schedules',
  'rules',
  'resourcelinks',
  'config',
  'capabilities',
] as const

type V1Resource = (typeof V1_RESOURCES)[number]

const V1_METHODS: HueV1Method[] = ['GET', 'PUT', 'POST', 'DELETE']
const V1_BODY_METHODS = new Set<HueV1Method>(['PUT', 'POST'])

interface HeyHueEndpoint {
  resource: string
  methods: HueV2Method[]
  description: string
}

const HEYHUE_ENDPOINTS: HeyHueEndpoint[] = [
  {
    resource: 'bridges',
    methods: ['GET', 'POST'],
    description:
      "Every bridge this backend remembers pairing with, keyed by bridgeid. Sub-path: a bridgeid for one, '<bridgeid>/check-for-changes' (POST) to run the \"What's changed?\" check, or '<bridgeid>/acknowledge-changes' (POST) to clear it.",
  },
  { resource: 'discover/local', methods: ['GET'], description: 'SSDP scan for bridges on the LAN.' },
  { resource: 'local/register', methods: ['POST'], description: 'Register a newly-paired local bridge.' },
  { resource: 'local/unregister', methods: ['POST'], description: 'Forget a paired local bridge.' },
  { resource: 'local/queue', methods: ['GET'], description: "This backend's own per-bridge request-queue status (QueueCounter's data). Sub-path: '?ip=<bridge-ip>'." },
  {
    resource: 'automations',
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    description: 'Automation engine automations. Sub-path: an id for GET/PUT/DELETE, or "<id>/test" to dry-run one.',
  },
  {
    resource: 'action-modules',
    methods: ['GET'],
    description: 'The pluggable action-module registry (Telegram, PagerDuty, ...) -- metadata only, never credentials.',
  },
  {
    resource: 'devices',
    methods: ['GET'],
    description:
      "Device version-history records (own table, piggybacked off ordinary bridge GETs -- see device_version_history in db.js). The only route under this prefix -- sub-path: '<deviceId>/version-history?bridgeId=<bridgeId>'.",
  },
  {
    resource: 'rooms',
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    description: "HeyHue's own room records (length/width/height, position). Sub-path: an id for GET/PUT/DELETE.",
  },
  {
    resource: 'fixtures',
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    description:
      "A room's own light groupings below the room level (own table). Sub-path: an id for PUT/DELETE, or '?roomId=<id>' on GET to filter.",
  },
  {
    resource: 'heyhue-scenes',
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    description:
      "HeyHue-native scenes (own table, not a bridge resource -- see the Scenes tab's own HeyHue sub-tab). Sub-path: an id for GET/PUT/DELETE, or deeper paths like '<id>/overrides/<roomId>', '<id>/activate/<roomId>', '<id>/active-targets'.",
  },
  {
    resource: 'scene-families',
    methods: ['GET', 'POST'],
    description:
      "The HeyHue/Hue scene-family registry behind Scenes' own picker. POST only via 'reconcile' (body: { scenes: [{id, name}] }), not a plain create.",
  },
  {
    resource: 'floors',
    methods: ['GET', 'POST', 'PUT'],
    description: "Every floor, for multi-floor layouts. Sub-path: '<floorNumber>/position-basis' (PUT) for the frozen canvas-size basis device positions are stored against.",
  },
  {
    resource: 'device-positions',
    methods: ['GET', 'PUT', 'DELETE'],
    description: "Every device's 2D Overview canvas position. Sub-path: a deviceId for GET/PUT/DELETE, or '<deviceId>/z' (PUT) to set just the height.",
  },
  {
    resource: 'light-designs',
    methods: ['GET', 'PUT'],
    description:
      "Per-entertainment-area saved LightDesigns (own table). Sub-path: a configId for the design list, '<configId>/active' for the active-design-id set, or '<configId>/playlist' for the playlist.",
  },
  { resource: 'settings', methods: ['GET', 'PUT'], description: 'App-wide HeyHue settings.' },
  {
    resource: 'events',
    methods: ['GET', 'DELETE'],
    description: "Logged automation-engine event history. Sub-path: 'resource-types' (GET) for the distinct list the Logged Events filter dropdown uses.",
  },
  { resource: 'auth/hue/status', methods: ['GET'], description: 'Whether a Remote-mode OAuth session is currently connected.' },
  { resource: 'auth/hue/logout', methods: ['POST'], description: 'Clears the stored Remote OAuth session.' },
  { resource: 'remote/state', methods: ['GET'], description: "The Remote-linked bridge's full v1 datastore, proxied through Hue's cloud." },
  {
    resource: 'entertainment/sessions',
    methods: ['GET'],
    description:
      "Every open DTLS session on this backend right now, regardless of bridge -- the same data Entertainment's own debug panel shows. Also the only way to check one specific configId (filter client-side; there's no separate single-item endpoint for this).",
  },
  {
    resource: 'entertainment/start',
    methods: ['POST'],
    description: 'Open a DTLS streaming session -- appKey/clientKey resolved server-side from `ip`, nothing secret to pass here.',
  },
  { resource: 'entertainment/stop', methods: ['POST'], description: 'Close a DTLS streaming session.' },
  { resource: 'entertainment/set', methods: ['POST'], description: 'Set live channel colors on an open session.' },
  {
    resource: 'entertainment/pause',
    methods: ['POST'],
    description: 'Briefly pauses frame transmission on an open session (body: { configId }) -- a mutating PUT on the configuration needs this around it.',
  },
  {
    resource: 'entertainment/resume',
    methods: ['POST'],
    description: 'Resumes frame transmission after /entertainment/pause (body: { configId }).',
  },
  {
    resource: 'entertainment/stop-behavior',
    methods: ['GET', 'PUT'],
    description: "What an area's lights do once sync stops (own table, not a CLIP v2 field). Sub-path: '?configId=<id>'.",
  },
  {
    resource: 'entertainment/desktop-audio/running',
    methods: ['GET'],
    description:
      'Every configId currently subscribed to the desktop-audio (cava) capture. Starting/stopping one needs a configId INSIDE the path (POST entertainment/<configId>/desktop-audio/start|stop) -- not constructible from this form\'s resource+sub-path shape, use the Entertainment row\'s own "Desktop audio" button instead.',
  },
  {
    resource: 'stress-test/endpoints',
    methods: ['GET'],
    description: "Every V2 resource type this feature knows how to stress -- Settings -> Stress Test's own device-type dropdown (backfills a best guess list on first call).",
  },
  { resource: 'stress-test/active', methods: ['GET'], description: 'The currently-running stress run, if any.' },
  {
    resource: 'stress-test/runs',
    methods: ['GET'],
    description: "The most recent stress-test run for one resource type. Sub-path: the resource type, e.g. 'light'.",
  },
  {
    resource: 'stress-test/start',
    methods: ['POST'],
    description: 'Starts a stress run (body: { bridgeId, resource, startRatePerMinute, stageMinutes, maxStages }) -- deliberately bypasses the normal request queue, see discovery.js.',
  },
  { resource: 'stress-test/stop', methods: ['POST'], description: "Stops whatever stress run is currently active, if any." },
]

function hcMethodsFor(resource: string): HueV2Method[] {
  return HEYHUE_ENDPOINTS.find((e) => e.resource === resource)?.methods ?? ['GET']
}

interface ApiSandboxViewProps {
  source: BridgeSource
  prefillRequest?: { resource: string; id?: string; nonce: number } | null
  onPrefillHandled?: () => void
}

interface ResultState {
  path: string
  method: string
  url: string
  data: unknown
  error: Error | null
  loading: boolean
}

function displayPath(path: string): string {
  return path === '' ? 'resource' : path
}

const HUE_BRIDGE_PORT = 443

function requestUrlFor(source: BridgeSource, version: 'v1' | 'v2', path: string): string {
  if (source.kind === 'local') {
    const base = `https://${source.bridgeIp}:${HUE_BRIDGE_PORT}`
    return version === 'v2' ? `${base}/clip/v2/resource${path ? `/${path}` : ''}` : `${base}/api/<appKey>/${path}`
  }
  const base = `https://api.meethue.com:${HUE_BRIDGE_PORT}`
  return version === 'v2'
    ? `${base}/route/clip/v2/resource${path ? `/${path}` : ''}`
    : `${base}/bridge/<username>/${path}`
}

export function ApiSandboxView({ source, prefillRequest, onPrefillHandled }: ApiSandboxViewProps) {
  const [apiVersion, setApiVersion] = useState<'v1' | 'v2' | 'heyhue'>(() => {
    const saved = loadApiSandboxTab()
    return saved === 'v1' || saved === 'heyhue' ? saved : 'v2'
  })

  const [resource, setResource] = useState<V2Selection>(V2_RESOURCE_TYPES[0])
  const [method, setMethod] = useState<HueV2Method>('GET')
  const [id, setId] = useState('')

  useEffect(() => {
    if (!prefillRequest) return
    const { resource, id } = prefillRequest
    if ((V2_RESOURCE_TYPES as readonly string[]).includes(resource)) {
      selectApiVersion('v2')
      setResource(resource as V2Selection)
      setId(id ?? '')
      setMethod('GET')
    } else if (HEYHUE_ENDPOINTS.some((e) => e.resource === resource)) {
      selectApiVersion('heyhue')
      setHcResource(resource)
      setHcSubPath(id ?? '')
      setHcMethod('GET')
    }
    onPrefillHandled?.()
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- only re-run on a genuinely new request (nonce), not every render
  }, [prefillRequest?.nonce])

  const [v1Resource, setV1Resource] = useState<V1Resource>(V1_RESOURCES[0])
  const [v1Method, setV1Method] = useState<HueV1Method>('GET')
  const [v1SubPath, setV1SubPath] = useState('')

  const [hcResource, setHcResource] = useState(HEYHUE_ENDPOINTS[0].resource)
  const [hcMethod, setHcMethod] = useState<HueV2Method>('GET')
  const [hcSubPath, setHcSubPath] = useState('')
  const hcEndpoint = HEYHUE_ENDPOINTS.find((e) => e.resource === hcResource) ?? HEYHUE_ENDPOINTS[0]
  const trimmedHcSubPath = hcSubPath.trim()
  const hcPath = trimmedHcSubPath
    ? `${hcResource}${trimmedHcSubPath.startsWith('?') ? '' : '/'}${trimmedHcSubPath}`
    : hcResource

  const [bodyText, setBodyText] = useState('')
  const [result, setResult] = useState<ResultState | null>(null)
  const [fileDumping, setFileDumping] = useState(false)
  const [fileDumpResult, setFileDumpResult] = useState<{ path: string } | null>(null)
  const [fileDumpError, setFileDumpError] = useState<string | null>(null)

  const availableVerbs = verbsFor(resource)
  const showsId = resource !== ALL_RESOURCES && ID_CAPABLE_METHODS.has(method)
  const idRequired = ID_REQUIRED_METHODS.has(method)
  const needsBody =
    apiVersion === 'v2' ? BODY_METHODS.has(method) : apiVersion === 'v1' ? V1_BODY_METHODS.has(v1Method) : BODY_METHODS.has(hcMethod)

  let bodyError: string | null = null
  if (needsBody && bodyText.trim()) {
    try {
      JSON.parse(bodyText)
    } catch (err) {
      bodyError = err instanceof Error ? err.message : 'Invalid JSON'
    }
  }

  const canSubmit = !(apiVersion === 'v2' && idRequired && !id.trim()) && !bodyError

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- syncing method to the resource's allowed verbs is intentional
    setMethod((prev) => (verbsFor(resource).includes(prev) ? prev : 'GET'))
  }, [resource])

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- syncing method to the resource's allowed verbs is intentional
    setHcMethod((prev) => (hcMethodsFor(hcResource).includes(prev) ? prev : 'GET'))
  }, [hcResource])

  const describeRequest = (): { path: string; method: string; url: string } => {
    if (apiVersion === 'v2') {
      const path = showsId && id.trim() ? `${resource}/${id.trim()}` : resource
      return { path, method, url: requestUrlFor(source, 'v2', path) }
    }
    if (apiVersion === 'heyhue') {
      return { path: hcPath, method: hcMethod, url: `${SERVER_URL}/${hcPath}` }
    }
    const path = v1SubPath.trim() ? `${v1Resource}/${v1SubPath.trim()}` : v1Resource
    return { path, method: v1Method, url: requestUrlFor(source, 'v1', path) }
  }

  const performRequest = (): Promise<unknown> => {
    const body = needsBody && bodyText.trim() ? (JSON.parse(bodyText) as unknown) : undefined

    if (apiVersion === 'v2') {
      const path = showsId && id.trim() ? `${resource}/${id.trim()}` : resource
      return getV2Resource(source, path, { method, body })
    }

    if (apiVersion === 'heyhue') {
      const url = `${SERVER_URL}/${hcPath}`
      return fetch(url, {
        method: hcMethod,
        headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      }).then(async (res) => {
        const data = (await res.json().catch(() => null)) as unknown
        if (!res.ok) throw new Error((data as { error?: string } | null)?.error ?? `HTTP ${res.status}`)
        return data
      })
    }

    const path = v1SubPath.trim() ? `${v1Resource}/${v1SubPath.trim()}` : v1Resource
    return getV1Resource(source, path, { method: v1Method, body })
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!canSubmit) return
    const { path, method, url } = describeRequest()
    setResult({ path, method, url, data: null, error: null, loading: true })
    performRequest()
      .then((data) => setResult({ path, method, url, data, error: null, loading: false }))
      .catch((error: Error) => setResult({ path, method, url, data: null, error, loading: false }))
  }

  const handleDumpToFile = () => {
    if (!canSubmit) return
    const { path, method, url } = describeRequest()
    setResult({ path, method, url, data: null, error: null, loading: true })
    setFileDumping(true)
    setFileDumpResult(null)
    setFileDumpError(null)
    performRequest()
      .then(async (data) => {
        setResult({ path, method, url, data, error: null, loading: false })
        setFileDumpResult(await dumpToFile({ path, method, url, data, apiVersion }))
      })
      .catch((error: Error) => {
        setResult({ path, method, url, data: null, error, loading: false })
        setFileDumpError(error.message)
      })
      .finally(() => setFileDumping(false))
  }

  const selectApiVersion = (version: 'v1' | 'v2' | 'heyhue') => {
    setApiVersion(version)
    saveApiSandboxTab(version)
    setResult(null)
    setFileDumpResult(null)
    setFileDumpError(null)
  }

  return (
    <div>
      <div className="box-tabs">
        <button type="button" className={apiVersion === 'v1' ? 'active' : undefined} onClick={() => selectApiVersion('v1')}>
          V1
        </button>
        <button type="button" className={apiVersion === 'v2' ? 'active' : undefined} onClick={() => selectApiVersion('v2')}>
          V2
        </button>
        <button
          type="button"
          className={apiVersion === 'heyhue' ? 'active' : undefined}
          onClick={() => selectApiVersion('heyhue')}
        >
          HeyHue
        </button>
      </div>

      <div className="content-box">
      {apiVersion === 'heyhue' && (
        <form className="content-header" onSubmit={handleSubmit}>
          <select
            className="endpoint-select"
            name="test-hc-resource"
            value={hcResource}
            onChange={(e) => {
              setHcResource(e.target.value)
              setHcSubPath('')
            }}
          >
            {HEYHUE_ENDPOINTS.map((ep) => (
              <option key={ep.resource} value={ep.resource}>
                {ep.resource}
              </option>
            ))}
          </select>

          <span className="method-badges">
            {hcEndpoint.methods.map((verb) => (
              <span key={verb} className={`method-badge ${METHOD_BADGE_CLASS[verb]}`}>
                {verb}
              </span>
            ))}
          </span>

          <select className="method-select" name="test-hc-method" value={hcMethod} onChange={(e) => setHcMethod(e.target.value as HueV2Method)}>
            {hcEndpoint.methods.map((verb) => (
              <option key={verb} value={verb}>
                {verb}
              </option>
            ))}
          </select>

          <input
            type="text"
            name="test-hc-sub-path"
            value={hcSubPath}
            onChange={(e) => setHcSubPath(e.target.value)}
            placeholder="id / sub-path (optional -- e.g. abc123, abc123/test, ?configId=abc123)"
            aria-label="Resource id, sub-path, or query string"
          />

          <button type="submit" disabled={!canSubmit || result?.loading}>
            Submit
          </button>

          <button type="button" onClick={handleDumpToFile} disabled={!canSubmit || result?.loading || fileDumping}>
            {fileDumping ? 'Dumping…' : 'Dump to a file'}
          </button>

          {needsBody && (
            <div className="content-header-break">
              <textarea
                name="test-hc-body"
                value={bodyText}
                onChange={(e) => setBodyText(e.target.value)}
                placeholder="JSON request body"
                className={bodyError ? 'textarea-invalid' : undefined}
                aria-label="JSON request body"
                aria-invalid={bodyError ? true : undefined}
              />
              {bodyError && <p className="entry-notice">Invalid JSON: {bodyError}</p>}
            </div>
          )}
        </form>
      )}

      {apiVersion === 'heyhue' && <p className="field-hint resource-description">{hcEndpoint.description}</p>}

      {apiVersion === 'v2' ? (
        <form className="content-header" onSubmit={handleSubmit}>
          <select
            className="endpoint-select"
            name="test-v2-resource"
            value={resource}
            onChange={(e) => {
              setResource(e.target.value as V2Selection)
              setId('')
            }}
          >
            <option value={ALL_RESOURCES}>resource (all types)</option>
            {V2_RESOURCE_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>

          <span className="method-badges">
            {availableVerbs.map((verb) => (
              <span key={verb} className={`method-badge ${METHOD_BADGE_CLASS[verb]}`}>
                {verb}
              </span>
            ))}
          </span>

          <select className="method-select" name="test-v2-method" value={method} onChange={(e) => setMethod(e.target.value as HueV2Method)}>
            {availableVerbs.map((verb) => (
              <option key={verb} value={verb}>
                {verb}
              </option>
            ))}
          </select>

          {showsId && (
            <input
              type="text"
              name="test-v2-id"
              value={id}
              onChange={(e) => setId(e.target.value)}
              placeholder={idRequired ? 'resource id' : 'resource id (optional -- blank = whole collection)'}
              aria-label="Resource id"
            />
          )}

          <button type="submit" disabled={!canSubmit || result?.loading}>
            Submit
          </button>

          <button type="button" onClick={handleDumpToFile} disabled={!canSubmit || result?.loading || fileDumping}>
            {fileDumping ? 'Dumping…' : 'Dump to a file'}
          </button>

          {needsBody && (
            <div className="content-header-break">
              <textarea
                name="test-v2-body"
                value={bodyText}
                onChange={(e) => setBodyText(e.target.value)}
                placeholder="JSON request body"
                className={bodyError ? 'textarea-invalid' : undefined}
                aria-label="JSON request body"
                aria-invalid={bodyError ? true : undefined}
              />
              {bodyError && <p className="entry-notice">Invalid JSON: {bodyError}</p>}
            </div>
          )}
        </form>
      ) : apiVersion === 'v1' ? (
        <form className="content-header" onSubmit={handleSubmit}>
          <select
            className="endpoint-select"
            name="test-v1-resource"
            value={v1Resource}
            onChange={(e) => {
              setV1Resource(e.target.value as V1Resource)
              setV1SubPath('')
            }}
          >
            {V1_RESOURCES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>

          <span className="method-badges">
            {V1_METHODS.map((verb) => (
              <span key={verb} className={`method-badge ${METHOD_BADGE_CLASS[verb]}`}>
                {verb}
              </span>
            ))}
          </span>

          <select className="method-select" name="test-v1-method" value={v1Method} onChange={(e) => setV1Method(e.target.value as HueV1Method)}>
            {V1_METHODS.map((verb) => (
              <option key={verb} value={verb}>
                {verb}
              </option>
            ))}
          </select>

          <input
            type="text"
            name="test-v1-sub-path"
            value={v1SubPath}
            onChange={(e) => setV1SubPath(e.target.value)}
            placeholder="id / sub-path (optional -- e.g. 1, 1/state, 1/action)"
            aria-label="Resource id or sub-path"
          />

          <button type="submit" disabled={!canSubmit || result?.loading}>
            Submit
          </button>

          <button type="button" onClick={handleDumpToFile} disabled={!canSubmit || result?.loading || fileDumping}>
            {fileDumping ? 'Dumping…' : 'Dump to a file'}
          </button>

          {needsBody && (
            <div className="content-header-break">
              <textarea
                name="test-v1-body"
                value={bodyText}
                onChange={(e) => setBodyText(e.target.value)}
                placeholder="JSON request body"
                className={bodyError ? 'textarea-invalid' : undefined}
                aria-label="JSON request body"
                aria-invalid={bodyError ? true : undefined}
              />
              {bodyError && <p className="entry-notice">Invalid JSON: {bodyError}</p>}
            </div>
          )}
        </form>
      ) : null}

      {apiVersion === 'v2' && (
        <p className="field-hint resource-description">{V2_RESOURCE_DESCRIPTIONS[resource]}</p>
      )}

      {fileDumpResult && <p className="field-hint">✓ Dumped to {fileDumpResult.path}</p>}
      {fileDumpError && (
        <p role="alert" className="field-hint">
          {fileDumpError}
        </p>
      )}

      {result && (
        <p className="request-line">
          <code>
            {result.method} {result.url}
          </code>
        </p>
      )}

      {result?.loading && (
        <p role="status">
          {result.method} {displayPath(result.path)}…
        </p>
      )}

      {result?.error && (
        <div role="alert">
          <p>
            {result.method} {displayPath(result.path)} failed: {result.error.message}
          </p>
        </div>
      )}

      {result?.data !== null && result?.data !== undefined && (
        <DataBox title={displayPath(result.path)} value={result.data} className="data-box-tall" />
      )}
      </div>
    </div>
  )
}
