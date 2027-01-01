import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { decryptSecret, encryptSecret, isEncryptedFormat } from './secretCrypto.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_DIR = path.join(__dirname, 'data')
fs.mkdirSync(DATA_DIR, { recursive: true })
const DB_FILE = path.join(DATA_DIR, '.heyhue.db')
const LEGACY_SESSION_FILE = path.join(DATA_DIR, '.remote-session.json')

export const db = new DatabaseSync(DB_FILE)

db.exec(`
  CREATE TABLE IF NOT EXISTS remote_session (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    access_token TEXT NOT NULL,
    refresh_token TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    username TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS bridges (
    bridge_id TEXT PRIMARY KEY,
    ip TEXT NOT NULL,
    app_key TEXT NOT NULL,
    client_key TEXT,
    last_seen_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS automations (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    bridge_id TEXT,
    trigger_type TEXT NOT NULL DEFAULT 'eventstream',
    trigger_json TEXT NOT NULL,
    action_type TEXT NOT NULL,
    action_json TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS rooms (
    id TEXT PRIMARY KEY,
    bridge_room_id TEXT,
    bridge_id TEXT,
    name TEXT NOT NULL,
    length_m REAL NOT NULL,
    width_m REAL NOT NULL,
    height_m REAL,
    x REAL,
    y REAL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS device_positions (
    device_id TEXT PRIMARY KEY,
    x REAL NOT NULL,
    y REAL NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS fixtures (
    id TEXT PRIMARY KEY,
    room_id TEXT NOT NULL,
    name TEXT NOT NULL,
    member_device_ids_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS floors (
    id TEXT PRIMARY KEY,
    bridge_id TEXT NOT NULL,
    floor_number INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE UNIQUE INDEX IF NOT EXISTS floors_bridge_number ON floors (bridge_id, floor_number);

  CREATE TABLE IF NOT EXISTS manual_power_entries (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    watts REAL NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS light_designs (
    config_id TEXT PRIMARY KEY,
    designs_json TEXT NOT NULL DEFAULT '[]',
    active_design_ids_json TEXT NOT NULL DEFAULT '[]',
    playlist_json TEXT,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS entertainment_area_settings (
    config_id TEXT PRIMARY KEY,
    stop_behavior_json TEXT,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS scene_families (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    member_scene_ids_json TEXT NOT NULL DEFAULT '[]',
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS heyhue_scenes (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    content_json TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS heyhue_scene_overrides (
    id TEXT PRIMARY KEY,
    scene_id TEXT NOT NULL,
    room_id TEXT NOT NULL,
    overrides_json TEXT NOT NULL DEFAULT '{}',
    updated_at INTEGER NOT NULL,
    UNIQUE (scene_id, room_id)
  );

  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    received_at INTEGER NOT NULL,
    resource_type TEXT,
    resource_id TEXT,
    raw_json TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS events_received_at ON events (received_at);
  CREATE INDEX IF NOT EXISTS events_resource_type ON events (resource_type);

  CREATE TABLE IF NOT EXISTS device_version_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bridge_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    device_name TEXT,
    model_id TEXT,
    software_version TEXT NOT NULL,
    observed_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS device_version_history_device ON device_version_history (bridge_id, device_id, observed_at);

  CREATE TABLE IF NOT EXISTS bridge_capability_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bridge_id TEXT NOT NULL,
    model_id TEXT,
    endpoint_hash TEXT NOT NULL,
    endpoint_list_json TEXT NOT NULL,
    observed_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS bridge_capability_history_bridge ON bridge_capability_history (bridge_id, observed_at);

  CREATE TABLE IF NOT EXISTS bridge_changes_acknowledged (
    bridge_id TEXT PRIMARY KEY,
    acknowledged_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS stress_test_endpoints (
    resource TEXT PRIMARY KEY,
    status TEXT NOT NULL DEFAULT 'untested',
    best_survived_rate_per_minute INTEGER,
    died_at_rate_per_minute INTEGER,
    died_status INTEGER,
    last_run_id TEXT,
    last_tested_at INTEGER
  );

  CREATE TABLE IF NOT EXISTS stress_test_runs (
    id TEXT PRIMARY KEY,
    bridge_id TEXT NOT NULL,
    resource TEXT NOT NULL,
    start_rate_per_minute INTEGER NOT NULL,
    stage_minutes INTEGER NOT NULL,
    max_stages INTEGER NOT NULL,
    outcome TEXT NOT NULL DEFAULT 'running',
    died_status INTEGER,
    started_at INTEGER NOT NULL,
    ended_at INTEGER
  );

  CREATE TABLE IF NOT EXISTS stress_test_stages (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL,
    stage_index INTEGER NOT NULL,
    rate_per_minute INTEGER NOT NULL,
    requests_sent INTEGER NOT NULL DEFAULT 0,
    requests_succeeded INTEGER NOT NULL DEFAULT 0,
    requests_failed INTEGER NOT NULL DEFAULT 0,
    avg_response_bytes INTEGER,
    min_response_bytes INTEGER,
    max_response_bytes INTEGER,
    actual_duration_ms INTEGER NOT NULL DEFAULT 0,
    died_status INTEGER
  );

  CREATE INDEX IF NOT EXISTS stress_test_stages_run ON stress_test_stages (run_id, stage_index);
`)

function ensureColumn(table, column, ddl) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all()
  if (!columns.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`)
  }
}

ensureColumn('events', 'bridge_id', 'bridge_id TEXT')
db.exec('CREATE INDEX IF NOT EXISTS events_bridge_id ON events (bridge_id)')

ensureColumn('automations', 'schedule_end_snapshot_json', 'schedule_end_snapshot_json TEXT')

function migrateRulesToAutomations() {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => t.name)
  if (!tables.includes('rules')) return
  const oldRows = db.prepare('SELECT * FROM rules').all()
  const insert = db.prepare(
    `INSERT INTO automations (id, name, enabled, bridge_id, trigger_type, trigger_json, action_type, action_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'eventstream', ?, ?, ?, ?, ?)`,
  )
  for (const row of oldRows) {
    const triggerJson = JSON.stringify({
      resourceType: row.resource_type ?? undefined,
      resourceId: row.resource_id ?? undefined,
      field: row.field,
      operator: row.operator,
      value: JSON.parse(row.value),
    })
    insert.run(row.id, row.name, row.enabled, row.bridge_id, triggerJson, row.action_type, row.action_json, row.created_at, row.updated_at)
  }
  db.exec('DROP TABLE rules')
  console.log(`[heyhue-server] migrated ${oldRows.length} rule(s) from the old "rules" table into "automations"`)
}
migrateRulesToAutomations()

ensureColumn('rooms', 'bridge_room_id', 'bridge_room_id TEXT')
db.exec(
  'CREATE UNIQUE INDEX IF NOT EXISTS rooms_bridge_room_id ON rooms (bridge_room_id) WHERE bridge_room_id IS NOT NULL',
)

ensureColumn('rooms', 'x', 'x REAL')
ensureColumn('rooms', 'y', 'y REAL')

ensureColumn('rooms', 'height_m', 'height_m REAL')

ensureColumn('rooms', 'bridge_id', 'bridge_id TEXT')
if (db.prepare('SELECT COUNT(*) AS count FROM bridges').get().count === 1) {
  db.exec(`
    UPDATE rooms SET bridge_id = (SELECT bridge_id FROM bridges LIMIT 1)
    WHERE bridge_id IS NULL
  `)
}

ensureColumn('rooms', 'floor_id', 'floor_id TEXT')

ensureColumn('rooms', 'vertices_json', 'vertices_json TEXT')

ensureColumn('device_positions', 'z', 'z REAL')

ensureColumn('bridges', 'client_key', 'client_key TEXT')

ensureColumn('bridges', 'heartbeat_scene_id', 'heartbeat_scene_id TEXT')

function migrateLegacySession() {
  if (getRemoteSession()) return
  let legacy
  try {
    legacy = JSON.parse(fs.readFileSync(LEGACY_SESSION_FILE, 'utf8'))
  } catch {
    return
  }
  if (!legacy?.accessToken) return
  setRemoteSession(legacy)
  fs.renameSync(LEGACY_SESSION_FILE, `${LEGACY_SESSION_FILE}.migrated`)
  console.log('[heyhue-server] migrated .remote-session.json into', DB_FILE)
}

export function getRemoteSession() {
  const row = db.prepare('SELECT * FROM remote_session WHERE id = 1').get()
  if (!row) return null
  return {
    accessToken: decryptSecret(row.access_token),
    refreshToken: decryptSecret(row.refresh_token),
    expiresAt: Number(row.expires_at),
    username: row.username,
  }
}

export function setRemoteSession(session) {
  db.prepare(
    `INSERT INTO remote_session (id, access_token, refresh_token, expires_at, username)
     VALUES (1, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET
       access_token = excluded.access_token,
       refresh_token = excluded.refresh_token,
       expires_at = excluded.expires_at,
       username = excluded.username`,
  ).run(encryptSecret(session.accessToken), encryptSecret(session.refreshToken), session.expiresAt, session.username)
}

export function clearRemoteSession() {
  db.prepare('DELETE FROM remote_session WHERE id = 1').run()
}

function rowToBridge(row) {
  let appKey = row.app_key
  let clientKey = row.client_key
  let dirty = false
  if (isEncryptedFormat(appKey)) {
    appKey = decryptSecret(appKey)
  } else {
    dirty = true
  }
  if (clientKey != null) {
    if (isEncryptedFormat(clientKey)) {
      clientKey = decryptSecret(clientKey)
    } else {
      dirty = true
    }
  }
  if (dirty) {
    db.prepare('UPDATE bridges SET app_key = ?, client_key = ? WHERE bridge_id = ?').run(
      encryptSecret(appKey),
      clientKey == null ? null : encryptSecret(clientKey),
      row.bridge_id,
    )
  }
  return {
    bridgeId: row.bridge_id,
    ip: row.ip,
    appKey,
    clientKey,
    lastSeenAt: row.last_seen_at,
    heartbeatSceneId: row.heartbeat_scene_id,
  }
}

export function listBridges() {
  return db.prepare('SELECT * FROM bridges ORDER BY last_seen_at DESC').all().map(rowToBridge)
}

export function getBridge(bridgeId) {
  const row = db.prepare('SELECT * FROM bridges WHERE bridge_id = ?').get(bridgeId)
  return row ? rowToBridge(row) : null
}

export function upsertBridge({ bridgeId, ip, appKey = null, clientKey = null }) {
  if (appKey == null) {
    db.prepare('UPDATE bridges SET ip = ?, last_seen_at = ? WHERE bridge_id = ?').run(ip, Date.now(), bridgeId)
    return
  }
  db.prepare(
    `INSERT INTO bridges (bridge_id, ip, app_key, client_key, last_seen_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (bridge_id) DO UPDATE SET
       ip = excluded.ip,
       app_key = excluded.app_key,
       client_key = COALESCE(excluded.client_key, client_key),
       last_seen_at = excluded.last_seen_at`,
  ).run(bridgeId, ip, encryptSecret(appKey), clientKey == null ? null : encryptSecret(clientKey), Date.now())
}

export function deleteBridgeByIp(ip) {
  db.prepare('DELETE FROM bridges WHERE ip = ?').run(ip)
}

export function setBridgeHeartbeatSceneId(bridgeId, sceneId) {
  db.prepare('UPDATE bridges SET heartbeat_scene_id = ? WHERE bridge_id = ?').run(sceneId, bridgeId)
}

export const SETTINGS_DEFAULTS = {
  eventLoggingEnabled: true,
  pairingRequired: false,
  pairingTokenEncrypted: null,
  homeLocation: null,
  timezone: null,
  timeFormat: '24h',
  newRelicEnabled: false,
  newRelicLicenseKey: '',
  newRelicAppName: 'HeyHue Backend',
  disabledActionModules: [],
  actionModuleServiceConfig: {},
  bridgeQueueMaxConcurrent: 1,
  bridgeQueueMinTimeMs: 50,
  telegramInboundError: null,
}

export function getSetting(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key)
  return row ? JSON.parse(row.value) : SETTINGS_DEFAULTS[key]
}

export function setSetting(key, value) {
  db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
  ).run(key, JSON.stringify(value))
}

export function getAllSettings() {
  return Object.fromEntries(Object.keys(SETTINGS_DEFAULTS).map((key) => [key, getSetting(key)]))
}

export function getLightDesigns(configId) {
  const row = db.prepare('SELECT designs_json FROM light_designs WHERE config_id = ?').get(configId)
  return row ? JSON.parse(row.designs_json) : []
}

export function saveLightDesigns(configId, designs) {
  db.prepare(
    `INSERT INTO light_designs (config_id, designs_json, active_design_ids_json, playlist_json, updated_at)
     VALUES (?, ?, '[]', NULL, ?)
     ON CONFLICT (config_id) DO UPDATE SET designs_json = excluded.designs_json, updated_at = excluded.updated_at`,
  ).run(configId, JSON.stringify(designs), Date.now())
}

export function getActiveDesignIds(configId) {
  const row = db.prepare('SELECT active_design_ids_json FROM light_designs WHERE config_id = ?').get(configId)
  return row ? JSON.parse(row.active_design_ids_json) : []
}

export function listAllLightDesigns() {
  const rows = db.prepare('SELECT config_id, designs_json, active_design_ids_json, playlist_json, updated_at FROM light_designs').all()
  return rows.map((row) => ({
    configId: row.config_id,
    designs: JSON.parse(row.designs_json),
    activeDesignIds: JSON.parse(row.active_design_ids_json),
    playlist: row.playlist_json ? JSON.parse(row.playlist_json) : null,
    updatedAt: row.updated_at,
  }))
}

export function deleteLightDesigns(configId) {
  db.prepare('DELETE FROM light_designs WHERE config_id = ?').run(configId)
}

export function saveActiveDesignIds(configId, designIds) {
  db.prepare(
    `INSERT INTO light_designs (config_id, designs_json, active_design_ids_json, playlist_json, updated_at)
     VALUES (?, '[]', ?, NULL, ?)
     ON CONFLICT (config_id) DO UPDATE SET active_design_ids_json = excluded.active_design_ids_json, updated_at = excluded.updated_at`,
  ).run(configId, JSON.stringify(designIds), Date.now())
}

export function listSceneFamilies() {
  const rows = db.prepare('SELECT id, name, member_scene_ids_json FROM scene_families').all()
  return rows.map((row) => ({ id: row.id, name: row.name, memberSceneIds: JSON.parse(row.member_scene_ids_json) }))
}

export function upsertSceneFamilyMember(name, sceneId) {
  const existing = db.prepare('SELECT id, member_scene_ids_json FROM scene_families WHERE name = ?').get(name)
  if (!existing) {
    const id = crypto.randomUUID()
    db.prepare(
      'INSERT INTO scene_families (id, name, member_scene_ids_json, updated_at) VALUES (?, ?, ?, ?)',
    ).run(id, name, JSON.stringify([sceneId]), Date.now())
    return id
  }
  const memberIds = JSON.parse(existing.member_scene_ids_json)
  if (!memberIds.includes(sceneId)) {
    db.prepare('UPDATE scene_families SET member_scene_ids_json = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify([...memberIds, sceneId]),
      Date.now(),
      existing.id,
    )
  }
  return existing.id
}

function rowToHeyHueScene(row) {
  return {
    id: row.id,
    name: row.name,
    content: JSON.parse(row.content_json),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function listHeyHueScenes() {
  return db.prepare('SELECT * FROM heyhue_scenes ORDER BY created_at ASC').all().map(rowToHeyHueScene)
}

export function getHeyHueScene(id) {
  const row = db.prepare('SELECT * FROM heyhue_scenes WHERE id = ?').get(id)
  return row ? rowToHeyHueScene(row) : null
}

export function createHeyHueScene({ name, content = {} }) {
  const id = crypto.randomUUID()
  const now = Date.now()
  db.prepare(
    'INSERT INTO heyhue_scenes (id, name, content_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
  ).run(id, name, JSON.stringify(content), now, now)
  return getHeyHueScene(id)
}

export function updateHeyHueScene(id, { name, content }) {
  const existing = getHeyHueScene(id)
  if (!existing) return null
  const merged = { name: name ?? existing.name, content: content ?? existing.content }
  db.prepare('UPDATE heyhue_scenes SET name = ?, content_json = ?, updated_at = ? WHERE id = ?').run(
    merged.name,
    JSON.stringify(merged.content),
    Date.now(),
    id,
  )
  return getHeyHueScene(id)
}

export function deleteHeyHueScene(id) {
  db.prepare('DELETE FROM heyhue_scenes WHERE id = ?').run(id)
}

export function getSceneOverride(sceneId, roomId) {
  const row = db.prepare('SELECT overrides_json FROM heyhue_scene_overrides WHERE scene_id = ? AND room_id = ?').get(sceneId, roomId)
  return row ? JSON.parse(row.overrides_json) : null
}

export function setSceneOverride(sceneId, roomId, overrides) {
  const existing = db.prepare('SELECT id FROM heyhue_scene_overrides WHERE scene_id = ? AND room_id = ?').get(sceneId, roomId)
  const id = existing?.id ?? crypto.randomUUID()
  db.prepare(
    `INSERT INTO heyhue_scene_overrides (id, scene_id, room_id, overrides_json, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (scene_id, room_id) DO UPDATE SET overrides_json = excluded.overrides_json, updated_at = excluded.updated_at`,
  ).run(id, sceneId, roomId, JSON.stringify(overrides), Date.now())
}

export function deleteSceneOverride(sceneId, roomId) {
  db.prepare('DELETE FROM heyhue_scene_overrides WHERE scene_id = ? AND room_id = ?').run(sceneId, roomId)
}

export function getLightDesignPlaylist(configId) {
  const row = db.prepare('SELECT playlist_json FROM light_designs WHERE config_id = ?').get(configId)
  return row?.playlist_json ? JSON.parse(row.playlist_json) : null
}

export function saveLightDesignPlaylist(configId, playlist) {
  db.prepare(
    `INSERT INTO light_designs (config_id, designs_json, active_design_ids_json, playlist_json, updated_at)
     VALUES (?, '[]', '[]', ?, ?)
     ON CONFLICT (config_id) DO UPDATE SET playlist_json = excluded.playlist_json, updated_at = excluded.updated_at`,
  ).run(configId, JSON.stringify(playlist), Date.now())
}

export function getStopBehavior(configId) {
  const row = db.prepare('SELECT stop_behavior_json FROM entertainment_area_settings WHERE config_id = ?').get(configId)
  return row?.stop_behavior_json ? JSON.parse(row.stop_behavior_json) : null
}

export function saveStopBehavior(configId, behavior) {
  db.prepare(
    `INSERT INTO entertainment_area_settings (config_id, stop_behavior_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT (config_id) DO UPDATE SET stop_behavior_json = excluded.stop_behavior_json, updated_at = excluded.updated_at`,
  ).run(configId, JSON.stringify(behavior), Date.now())
}

export function deleteStopBehavior(configId) {
  db.prepare('DELETE FROM entertainment_area_settings WHERE config_id = ?').run(configId)
}

export function getBridgeIdByIp(ip) {
  return db.prepare('SELECT bridge_id FROM bridges WHERE ip = ?').get(ip)?.bridge_id ?? null
}

export function recordDeviceVersionIfChanged(bridgeId, deviceId, deviceName, modelId, softwareVersion) {
  const last = db
    .prepare('SELECT software_version FROM device_version_history WHERE bridge_id = ? AND device_id = ? ORDER BY observed_at DESC LIMIT 1')
    .get(bridgeId, deviceId)
  if (last?.software_version === softwareVersion) return
  db.prepare(
    `INSERT INTO device_version_history (bridge_id, device_id, device_name, model_id, software_version, observed_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(bridgeId, deviceId, deviceName ?? null, modelId ?? null, softwareVersion, Date.now())
}

export function getDeviceVersionHistory(bridgeId, deviceId) {
  return db
    .prepare('SELECT device_name, model_id, software_version, observed_at FROM device_version_history WHERE bridge_id = ? AND device_id = ? ORDER BY observed_at ASC')
    .all(bridgeId, deviceId)
    .map((row) => ({
      deviceName: row.device_name,
      modelId: row.model_id,
      softwareVersion: row.software_version,
      observedAt: row.observed_at,
    }))
}

export function recordBridgeCapabilityIfChanged(bridgeId, modelId, endpointHash, endpointList) {
  const last = db
    .prepare('SELECT endpoint_hash FROM bridge_capability_history WHERE bridge_id = ? ORDER BY observed_at DESC LIMIT 1')
    .get(bridgeId)
  if (last?.endpoint_hash === endpointHash) return
  db.prepare(
    `INSERT INTO bridge_capability_history (bridge_id, model_id, endpoint_hash, endpoint_list_json, observed_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(bridgeId, modelId ?? null, endpointHash, JSON.stringify(endpointList), Date.now())
}

export function getAcknowledgedAt(bridgeId) {
  return db.prepare('SELECT acknowledged_at FROM bridge_changes_acknowledged WHERE bridge_id = ?').get(bridgeId)?.acknowledged_at ?? 0
}

export function setAcknowledgedAt(bridgeId, timestamp) {
  db.prepare(
    `INSERT INTO bridge_changes_acknowledged (bridge_id, acknowledged_at) VALUES (?, ?)
     ON CONFLICT (bridge_id) DO UPDATE SET acknowledged_at = excluded.acknowledged_at`,
  ).run(bridgeId, timestamp)
}

export function getBridgeChangesSummary(bridgeId, sinceTimestamp) {
  const versionChanges = db
    .prepare(
      `SELECT device_id, device_name, model_id, software_version, observed_at
       FROM device_version_history dvh
       WHERE bridge_id = ? AND observed_at > ?
         AND EXISTS (
           SELECT 1 FROM device_version_history dvh2
           WHERE dvh2.bridge_id = dvh.bridge_id AND dvh2.device_id = dvh.device_id AND dvh2.observed_at < dvh.observed_at
         )
       ORDER BY observed_at ASC`,
    )
    .all(bridgeId, sinceTimestamp)
    .map((row) => ({
      deviceId: row.device_id,
      deviceName: row.device_name,
      modelId: row.model_id,
      softwareVersion: row.software_version,
      observedAt: row.observed_at,
    }))

  const endpointsChanged = Boolean(
    db
      .prepare(
        `SELECT 1 FROM bridge_capability_history bch
         WHERE bridge_id = ? AND observed_at > ?
           AND EXISTS (
             SELECT 1 FROM bridge_capability_history bch2
             WHERE bch2.bridge_id = bch.bridge_id AND bch2.observed_at < bch.observed_at
           )
         LIMIT 1`,
      )
      .get(bridgeId, sinceTimestamp),
  )

  return { versionChanges, endpointsChanged }
}

function rowToAutomation(row) {
  const trigger = { type: row.trigger_type, ...JSON.parse(row.trigger_json) }
  if (trigger.type === 'webhook' && trigger.secret) {
    if (isEncryptedFormat(trigger.secret)) {
      trigger.secret = decryptSecret(trigger.secret)
    } else {
      const healed = encryptSecret(trigger.secret)
      db.prepare('UPDATE automations SET trigger_json = ? WHERE id = ?').run(
        JSON.stringify({ ...JSON.parse(row.trigger_json), secret: healed }),
        row.id,
      )
    }
  }
  return {
    id: row.id,
    name: row.name,
    enabled: Boolean(row.enabled),
    bridgeId: row.bridge_id,
    trigger,
    action: { type: row.action_type, ...JSON.parse(row.action_json) },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function listAutomations() {
  return db.prepare('SELECT * FROM automations ORDER BY created_at ASC').all().map(rowToAutomation)
}

export function getAutomation(id) {
  const row = db.prepare('SELECT * FROM automations WHERE id = ?').get(id)
  return row ? rowToAutomation(row) : null
}

export function createAutomation({ name, enabled = true, bridgeId = null, trigger, action }) {
  const id = crypto.randomUUID()
  const now = Date.now()
  const { type: actionType, ...actionRest } = action
  const { type: triggerType, ...triggerRest } = trigger
  if (triggerType === 'webhook' && !triggerRest.secret) {
    triggerRest.secret = crypto.randomBytes(24).toString('base64url')
  }
  if (triggerType === 'webhook' && triggerRest.secret) {
    triggerRest.secret = encryptSecret(triggerRest.secret)
  }
  db.prepare(
    `INSERT INTO automations
      (id, name, enabled, bridge_id, trigger_type, trigger_json, action_type, action_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    name,
    enabled ? 1 : 0,
    bridgeId,
    triggerType,
    JSON.stringify(triggerRest),
    actionType,
    JSON.stringify(actionRest),
    now,
    now,
  )
  return getAutomation(id)
}

export function updateAutomation(id, { name, enabled, bridgeId, trigger, action }) {
  const existing = getAutomation(id)
  if (!existing) return null
  const merged = {
    name: name ?? existing.name,
    enabled: enabled ?? existing.enabled,
    bridgeId: bridgeId !== undefined ? bridgeId : existing.bridgeId,
    trigger: trigger ?? existing.trigger,
    action: action ?? existing.action,
  }
  const { type: triggerType, ...triggerRest } = merged.trigger
  const { type: actionType, ...actionRest } = merged.action
  if (triggerType === 'webhook' && triggerRest.secret) {
    triggerRest.secret = encryptSecret(triggerRest.secret)
  }
  db.prepare(
    `UPDATE automations SET
       name = ?, enabled = ?, bridge_id = ?, trigger_type = ?, trigger_json = ?,
       action_type = ?, action_json = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    merged.name,
    merged.enabled ? 1 : 0,
    merged.bridgeId,
    triggerType,
    JSON.stringify(triggerRest),
    actionType,
    JSON.stringify(actionRest),
    Date.now(),
    id,
  )
  return getAutomation(id)
}

export function deleteAutomation(id) {
  db.prepare('DELETE FROM automations WHERE id = ?').run(id)
}

export function getScheduleEndSnapshot(id) {
  const row = db.prepare('SELECT schedule_end_snapshot_json FROM automations WHERE id = ?').get(id)
  return row?.schedule_end_snapshot_json ? JSON.parse(row.schedule_end_snapshot_json) : null
}

export function setScheduleEndSnapshot(id, snapshot) {
  db.prepare('UPDATE automations SET schedule_end_snapshot_json = ? WHERE id = ?').run(
    snapshot ? JSON.stringify(snapshot) : null,
    id,
  )
}

function rowToRoom(row) {
  return {
    id: row.id,
    bridgeRoomId: row.bridge_room_id,
    bridgeId: row.bridge_id,
    floorId: row.floor_id,
    name: row.name,
    lengthM: row.length_m,
    widthM: row.width_m,
    heightM: row.height_m,
    x: row.x,
    y: row.y,
    vertices: row.vertices_json ? JSON.parse(row.vertices_json) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function listRooms(bridgeId, floorId) {
  if (!bridgeId) {
    return db.prepare('SELECT * FROM rooms ORDER BY created_at ASC').all().map(rowToRoom)
  }
  if (floorId === undefined) {
    return db
      .prepare('SELECT * FROM rooms WHERE bridge_id = ? OR bridge_id IS NULL ORDER BY created_at ASC')
      .all(bridgeId)
      .map(rowToRoom)
  }
  if (floorId === null) {
    return db
      .prepare(
        'SELECT * FROM rooms WHERE (bridge_id = ? OR bridge_id IS NULL) AND floor_id IS NULL ORDER BY created_at ASC',
      )
      .all(bridgeId)
      .map(rowToRoom)
  }
  return db
    .prepare('SELECT * FROM rooms WHERE (bridge_id = ? OR bridge_id IS NULL) AND floor_id = ? ORDER BY created_at ASC')
    .all(bridgeId, floorId)
    .map(rowToRoom)
}

export function getRoom(id) {
  const row = db.prepare('SELECT * FROM rooms WHERE id = ?').get(id)
  return row ? rowToRoom(row) : null
}

export function getRoomByBridgeRoomId(bridgeRoomId) {
  const row = db.prepare('SELECT * FROM rooms WHERE bridge_room_id = ?').get(bridgeRoomId)
  return row ? rowToRoom(row) : null
}

export function createRoom({ bridgeRoomId, bridgeId, floorId, name, lengthM, widthM, heightM }) {
  const id = crypto.randomUUID()
  const now = Date.now()
  db.prepare(
    'INSERT INTO rooms (id, bridge_room_id, bridge_id, floor_id, name, length_m, width_m, height_m, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(id, bridgeRoomId, bridgeId ?? null, floorId ?? null, name, lengthM, widthM, heightM ?? null, now, now)
  return getRoom(id)
}

export function updateRoom(id, { name, lengthM, widthM, heightM, x, y, vertices, bridgeRoomId }) {
  const existing = getRoom(id)
  if (!existing) return null
  const merged = {
    name: name ?? existing.name,
    lengthM: lengthM ?? existing.lengthM,
    widthM: widthM ?? existing.widthM,
    heightM: heightM !== undefined ? heightM : existing.heightM,
    x: x ?? existing.x,
    y: y ?? existing.y,
    vertices: vertices !== undefined ? vertices : existing.vertices,
    bridgeRoomId: bridgeRoomId !== undefined ? bridgeRoomId : existing.bridgeRoomId,
  }
  db.prepare(
    'UPDATE rooms SET name = ?, length_m = ?, width_m = ?, height_m = ?, x = ?, y = ?, vertices_json = ?, bridge_room_id = ?, updated_at = ? WHERE id = ?',
  ).run(
    merged.name,
    merged.lengthM,
    merged.widthM,
    merged.heightM,
    merged.x,
    merged.y,
    merged.vertices ? JSON.stringify(merged.vertices) : null,
    merged.bridgeRoomId,
    Date.now(),
    id,
  )
  return getRoom(id)
}

export function deleteRoom(id) {
  db.prepare('DELETE FROM rooms WHERE id = ?').run(id)
  db.prepare('DELETE FROM fixtures WHERE room_id = ?').run(id)
}

function rowToFloor(row) {
  return { id: row.id, bridgeId: row.bridge_id, floorNumber: row.floor_number, createdAt: row.created_at }
}

export function listFloors(bridgeId) {
  if (!bridgeId) return []
  return db.prepare('SELECT * FROM floors WHERE bridge_id = ? ORDER BY floor_number ASC').all(bridgeId).map(rowToFloor)
}

export function createFloor(bridgeId, direction) {
  const numbers = [0, ...listFloors(bridgeId).map((f) => f.floorNumber)]
  const floorNumber = direction === 'above' ? Math.max(...numbers) + 1 : Math.min(...numbers) - 1
  const id = crypto.randomUUID()
  const now = Date.now()
  db.prepare('INSERT INTO floors (id, bridge_id, floor_number, created_at) VALUES (?, ?, ?, ?)').run(
    id,
    bridgeId,
    floorNumber,
    now,
  )
  return rowToFloor({ id, bridge_id: bridgeId, floor_number: floorNumber, created_at: now })
}

function floorPositionBasisKey(bridgeId, floorNumber) {
  return `floorPositionBasis:${bridgeId}:${floorNumber}`
}

export function getFloorPositionBasis(bridgeId, floorNumber) {
  return getSetting(floorPositionBasisKey(bridgeId, floorNumber)) ?? null
}

export function setFloorPositionBasis(bridgeId, floorNumber, width, height) {
  setSetting(floorPositionBasisKey(bridgeId, floorNumber), { width, height })
}

export function cleanupEmptyFloor(bridgeId, floorId) {
  if (!floorId) return
  const remaining = db.prepare('SELECT COUNT(*) AS count FROM rooms WHERE floor_id = ?').get(floorId).count
  if (remaining > 0) return
  const floor = db.prepare('SELECT * FROM floors WHERE id = ?').get(floorId)
  if (!floor) return
  db.prepare('DELETE FROM floors WHERE id = ?').run(floorId)
  if (floor.floor_number > 0) {
    db.prepare('UPDATE floors SET floor_number = floor_number - 1 WHERE bridge_id = ? AND floor_number > ?').run(
      bridgeId,
      floor.floor_number,
    )
  } else if (floor.floor_number < 0) {
    db.prepare('UPDATE floors SET floor_number = floor_number + 1 WHERE bridge_id = ? AND floor_number < ?').run(
      bridgeId,
      floor.floor_number,
    )
  }
}

function rowToDevicePosition(row) {
  return { deviceId: row.device_id, x: row.x, y: row.y, z: row.z, updatedAt: row.updated_at }
}

export function listDevicePositions() {
  return db.prepare('SELECT * FROM device_positions').all().map(rowToDevicePosition)
}

export function getDevicePosition(deviceId) {
  const row = db.prepare('SELECT * FROM device_positions WHERE device_id = ?').get(deviceId)
  return row ? rowToDevicePosition(row) : null
}

export function setDevicePosition(deviceId, x, y) {
  db.prepare(
    `INSERT INTO device_positions (device_id, x, y, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (device_id) DO UPDATE SET x = excluded.x, y = excluded.y, updated_at = excluded.updated_at`,
  ).run(deviceId, x, y, Date.now())
}

export function setDeviceHeight(deviceId, z) {
  db.prepare('UPDATE device_positions SET z = ?, updated_at = ? WHERE device_id = ?').run(z, Date.now(), deviceId)
}

export function deleteDevicePositions(deviceIds) {
  const stmt = db.prepare('DELETE FROM device_positions WHERE device_id = ?')
  for (const deviceId of deviceIds) stmt.run(deviceId)
}

function rowToFixture(row) {
  return {
    id: row.id,
    roomId: row.room_id,
    name: row.name,
    memberDeviceIds: JSON.parse(row.member_device_ids_json),
    updatedAt: row.updated_at,
  }
}

export function listFixtures(roomId) {
  const rows = roomId
    ? db.prepare('SELECT * FROM fixtures WHERE room_id = ?').all(roomId)
    : db.prepare('SELECT * FROM fixtures').all()
  return rows.map(rowToFixture)
}

export function getFixture(id) {
  const row = db.prepare('SELECT * FROM fixtures WHERE id = ?').get(id)
  return row ? rowToFixture(row) : null
}

export function createFixture({ roomId, name, memberDeviceIds }) {
  const id = crypto.randomUUID()
  const now = Date.now()
  db.prepare(
    'INSERT INTO fixtures (id, room_id, name, member_device_ids_json, updated_at) VALUES (?, ?, ?, ?, ?)',
  ).run(id, roomId, name, JSON.stringify(memberDeviceIds), now)
  return getFixture(id)
}

export function updateFixture(id, { name, memberDeviceIds }) {
  const existing = getFixture(id)
  if (!existing) return null
  db.prepare('UPDATE fixtures SET name = ?, member_device_ids_json = ?, updated_at = ? WHERE id = ?').run(
    name ?? existing.name,
    JSON.stringify(memberDeviceIds ?? existing.memberDeviceIds),
    Date.now(),
    id,
  )
  return getFixture(id)
}

export function deleteFixture(id) {
  db.prepare('DELETE FROM fixtures WHERE id = ?').run(id)
}

function rowToManualPowerEntry(row) {
  return { id: row.id, name: row.name, watts: row.watts, createdAt: row.created_at }
}

export function listManualPowerEntries() {
  return db.prepare('SELECT * FROM manual_power_entries ORDER BY created_at ASC').all().map(rowToManualPowerEntry)
}

export function createManualPowerEntry({ name, watts }) {
  const id = crypto.randomUUID()
  db.prepare('INSERT INTO manual_power_entries (id, name, watts, created_at) VALUES (?, ?, ?, ?)').run(id, name, watts, Date.now())
  return rowToManualPowerEntry(db.prepare('SELECT * FROM manual_power_entries WHERE id = ?').get(id))
}

export function deleteManualPowerEntry(id) {
  db.prepare('DELETE FROM manual_power_entries WHERE id = ?').run(id)
}

export function logEvent({ bridgeId, resourceType, resourceId, raw }) {
  db.prepare(
    'INSERT INTO events (received_at, bridge_id, resource_type, resource_id, raw_json) VALUES (?, ?, ?, ?, ?)',
  ).run(Date.now(), bridgeId ?? null, resourceType ?? null, resourceId ?? null, JSON.stringify(raw))
}

function rowToEvent(row) {
  return {
    id: row.id,
    receivedAt: row.received_at,
    bridgeId: row.bridge_id,
    resourceType: row.resource_type,
    resourceId: row.resource_id,
    raw: JSON.parse(row.raw_json),
  }
}

const SORT_COLUMNS = {
  receivedAt: 'received_at',
  resourceType: 'resource_type',
  resourceId: 'resource_id',
}

function eventFilterClauses({ since, until, resourceType, bridgeId, search }) {
  const clauses = []
  const params = []
  if (since !== undefined) {
    clauses.push('received_at >= ?')
    params.push(since)
  }
  if (until !== undefined) {
    clauses.push('received_at <= ?')
    params.push(until)
  }
  if (resourceType) {
    clauses.push('resource_type = ?')
    params.push(resourceType)
  }
  if (bridgeId) {
    clauses.push('bridge_id = ?')
    params.push(bridgeId)
  }
  if (search) {
    clauses.push('(resource_type LIKE ? OR resource_id LIKE ? OR raw_json LIKE ?)')
    const term = `%${search}%`
    params.push(term, term, term)
  }
  return { where: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '', params }
}

export function listEvents({
  since,
  until,
  resourceType,
  bridgeId,
  search,
  sortKey = 'receivedAt',
  sortDir = 'desc',
  limit = 4000,
  offset = 0,
} = {}) {
  const { where, params } = eventFilterClauses({ since, until, resourceType, bridgeId, search })
  const column = SORT_COLUMNS[sortKey] ?? SORT_COLUMNS.receivedAt
  const direction = sortDir === 'asc' ? 'ASC' : 'DESC'
  return db
    .prepare(`SELECT * FROM events ${where} ORDER BY ${column} ${direction} LIMIT ? OFFSET ?`)
    .all(...params, limit, offset)
    .map(rowToEvent)
}

export function countEvents({ since, until, resourceType, bridgeId, search } = {}) {
  const { where, params } = eventFilterClauses({ since, until, resourceType, bridgeId, search })
  return db.prepare(`SELECT COUNT(*) AS count FROM events ${where}`).get(...params).count
}

export function listEventResourceTypes() {
  return db
    .prepare('SELECT DISTINCT resource_type FROM events WHERE resource_type IS NOT NULL ORDER BY resource_type')
    .all()
    .map((r) => r.resource_type)
}

export function clearEvents() {
  db.prepare('DELETE FROM events').run()
}

export function listStressTestEndpoints() {
  return db.prepare('SELECT * FROM stress_test_endpoints ORDER BY resource ASC').all().map((row) => ({
    resource: row.resource,
    status: row.status,
    bestSurvivedRatePerMinute: row.best_survived_rate_per_minute,
    diedAtRatePerMinute: row.died_at_rate_per_minute,
    diedStatus: row.died_status,
    lastRunId: row.last_run_id,
    lastTestedAt: row.last_tested_at,
  }))
}

export function seedStressTestEndpoints(resourceNames) {
  const insert = db.prepare('INSERT OR IGNORE INTO stress_test_endpoints (resource) VALUES (?)')
  for (const resource of resourceNames) insert.run(resource)
}

function rowToStressTestStage(row) {
  return {
    id: row.id,
    runId: row.run_id,
    stageIndex: row.stage_index,
    ratePerMinute: row.rate_per_minute,
    requestsSent: row.requests_sent,
    requestsSucceeded: row.requests_succeeded,
    requestsFailed: row.requests_failed,
    avgResponseBytes: row.avg_response_bytes,
    minResponseBytes: row.min_response_bytes,
    maxResponseBytes: row.max_response_bytes,
    actualDurationMs: row.actual_duration_ms,
    diedStatus: row.died_status,
  }
}

function rowToStressTestRun(row) {
  return {
    id: row.id,
    bridgeId: row.bridge_id,
    resource: row.resource,
    startRatePerMinute: row.start_rate_per_minute,
    stageMinutes: row.stage_minutes,
    maxStages: row.max_stages,
    outcome: row.outcome,
    diedStatus: row.died_status,
    startedAt: row.started_at,
    endedAt: row.ended_at,
  }
}

export function createStressTestRun({ bridgeId, resource, startRatePerMinute, stageMinutes, maxStages }) {
  const id = crypto.randomUUID()
  db.prepare(
    `INSERT INTO stress_test_runs (id, bridge_id, resource, start_rate_per_minute, stage_minutes, max_stages, started_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, bridgeId, resource, startRatePerMinute, stageMinutes, maxStages, Date.now())
  return id
}

export function finishStressTestRun(runId, { outcome, diedStatus = null }) {
  db.prepare('UPDATE stress_test_runs SET outcome = ?, died_status = ?, ended_at = ? WHERE id = ?').run(
    outcome,
    diedStatus,
    Date.now(),
    runId,
  )
}

export function getStressTestRun(runId) {
  const row = db.prepare('SELECT * FROM stress_test_runs WHERE id = ?').get(runId)
  if (!row) return null
  const stages = db
    .prepare('SELECT * FROM stress_test_stages WHERE run_id = ? ORDER BY stage_index ASC')
    .all(runId)
    .map(rowToStressTestStage)
  return { ...rowToStressTestRun(row), stages }
}

export function getLatestStressTestRun(resource) {
  const row = db.prepare('SELECT * FROM stress_test_runs WHERE resource = ? ORDER BY started_at DESC LIMIT 1').get(resource)
  if (!row) return null
  return getStressTestRun(row.id)
}

export function createStressTestStage({ runId, stageIndex, ratePerMinute }) {
  const id = crypto.randomUUID()
  db.prepare('INSERT INTO stress_test_stages (id, run_id, stage_index, rate_per_minute) VALUES (?, ?, ?, ?)').run(
    id,
    runId,
    stageIndex,
    ratePerMinute,
  )
  return id
}

export function updateStressTestStage(
  stageId,
  { requestsSent, requestsSucceeded, requestsFailed, avgResponseBytes, minResponseBytes, maxResponseBytes, actualDurationMs, diedStatus = null },
) {
  db.prepare(
    `UPDATE stress_test_stages SET
       requests_sent = ?, requests_succeeded = ?, requests_failed = ?,
       avg_response_bytes = ?, min_response_bytes = ?, max_response_bytes = ?,
       actual_duration_ms = ?, died_status = ?
     WHERE id = ?`,
  ).run(
    requestsSent,
    requestsSucceeded,
    requestsFailed,
    avgResponseBytes ?? null,
    minResponseBytes ?? null,
    maxResponseBytes ?? null,
    actualDurationMs,
    diedStatus,
    stageId,
  )
}

export function upsertStressTestEndpointResult(resource, { outcome, ratePerMinuteReached, diedStatus, runId }) {
  const existing = db.prepare('SELECT * FROM stress_test_endpoints WHERE resource = ?').get(resource)
  const bestSurvivedRatePerMinute =
    outcome === 'survived'
      ? Math.max(ratePerMinuteReached, existing?.best_survived_rate_per_minute ?? 0)
      : (existing?.best_survived_rate_per_minute ?? null)
  const diedAtRatePerMinute = outcome === 'died' ? ratePerMinuteReached : (existing?.died_at_rate_per_minute ?? null)
  const resolvedDiedStatus = outcome === 'died' ? diedStatus : (existing?.died_status ?? null)
  db.prepare(
    `INSERT INTO stress_test_endpoints (resource, status, best_survived_rate_per_minute, died_at_rate_per_minute, died_status, last_run_id, last_tested_at)
     VALUES (?, 'tested', ?, ?, ?, ?, ?)
     ON CONFLICT (resource) DO UPDATE SET
       status = 'tested', best_survived_rate_per_minute = excluded.best_survived_rate_per_minute,
       died_at_rate_per_minute = excluded.died_at_rate_per_minute, died_status = excluded.died_status,
       last_run_id = excluded.last_run_id, last_tested_at = excluded.last_tested_at`,
  ).run(resource, bestSurvivedRatePerMinute, diedAtRatePerMinute, resolvedDiedStatus, runId, Date.now())
}

export function reconcileOrphanedStressRuns() {
  const orphaned = db.prepare("SELECT id, resource FROM stress_test_runs WHERE outcome = 'running'").all()
  if (orphaned.length === 0) return
  db.prepare("UPDATE stress_test_runs SET outcome = 'stopped', ended_at = ? WHERE outcome = 'running'").run(Date.now())
  for (const run of orphaned) {
    console.warn(`[heyhue-server] Stress test run ${run.id} (${run.resource}) was still 'running' at startup -- marked 'stopped' (interrupted, not a real death).`)
  }
}

migrateLegacySession()
