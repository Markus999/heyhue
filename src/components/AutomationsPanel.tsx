import { useCallback, useEffect, useRef, useState } from 'react'
import type { Automation, AutomationInput, AutomationTrigger, EventstreamTrigger } from '../api/hueAutomations'
import { listActionModules } from '../api/hueAutomations'
import { useAutomations } from '../hooks/useAutomations'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { getBridgeScenes, getCurrentBridgeId, type BridgeSource } from '../lib/bridgeSource'
import { describeRecurrenceDays } from '../lib/automationSchedule'
import {
  buildHueScheduleConfiguration,
  createHueScheduleInstance,
  deleteHueAutomationInstance,
  listHueScheduleAutomations,
  setHueAutomationEnabled,
  setHueScheduleInstance,
} from '../lib/hueNativeAutomations'
import {
  dismissAutomationsHueNativeNotice,
  loadAutomationsHueNativeNoticeDismissed,
  loadAutomationsTab,
  saveAutomationsTab,
} from '../lib/storage'
import { AutomationForm } from './AutomationForm'
import { DeleteAutomationDialog } from './DeleteAutomationDialog'
import { MarqueeText } from './MarqueeText'
import { PowerSwitch } from './PowerSwitch'
import { ResourceIdButton } from './ResourceIdButton'

const OPERATOR_SYMBOLS: Record<string, string> = {
  eq: '=',
  neq: '≠',
  gt: '>',
  gte: '≥',
  lt: '<',
  lte: '≤',
}

const TRIGGER_TYPE_LABELS: Record<AutomationTrigger['type'], string> = {
  eventstream: 'EventStream',
  webhook: 'Webhook',
  'schedule-native': 'Schedule',
  'automation-gate': 'Gated EventStream',
}

function simplifyFieldPath(field: string): string {
  const parts = field.split('.')
  return parts.length === 2 && parts[0] === parts[1] ? parts[0] : field
}

function resourceTypeFor(automation: Automation): string | null {
  const { trigger } = automation
  if (trigger.type === 'eventstream') return trigger.resourceType ?? null
  if (trigger.type === 'automation-gate') return trigger.innerTrigger.resourceType ?? null
  return null
}

function describeEventstreamTrigger(trigger: EventstreamTrigger): string {
  const resourceLabel = trigger.resourceId ? (trigger.resourceName ?? `#${trigger.resourceId}`) : null
  const scope = resourceLabel ? `${resourceLabel}: ` : ''
  return `${scope}${simplifyFieldPath(trigger.field)} ${OPERATOR_SYMBOLS[trigger.operator] ?? trigger.operator} ${trigger.value}`
}

function describeTrigger(automation: Automation): string {
  const { trigger } = automation
  if (trigger.type === 'webhook') return `webhook → /webhooks/${trigger.slug}`
  if (trigger.type === 'schedule-native') {
    const timePart = trigger.anchor
      ? `${trigger.anchor}${(trigger.anchorOffsetMinutes ?? 0) >= 0 ? '+' : ''}${trigger.anchorOffsetMinutes ?? 0}min`
      : `${describeRecurrenceDays(trigger.recurrenceDays)} at ${String(trigger.hour).padStart(2, '0')}:${String(trigger.minute).padStart(2, '0')}`
    const endTimePart = trigger.endAnchor
      ? `${trigger.endAnchor}${(trigger.endAnchorOffsetMinutes ?? 0) >= 0 ? '+' : ''}${trigger.endAnchorOffsetMinutes ?? 0}min`
      : trigger.endHour !== undefined && trigger.endMinute !== undefined
        ? `${String(trigger.endHour).padStart(2, '0')}:${String(trigger.endMinute).padStart(2, '0')}`
        : null
    const extras = [trigger.jitterMinutes && `±${trigger.jitterMinutes}min`, endTimePart && `until ${endTimePart}`].filter(Boolean)
    return `schedule: ${timePart}${extras.length ? ` (${extras.join(', ')})` : ''}`
  }
  if (trigger.type === 'automation-gate') {
    return `gated by bridge automation, if also ${describeEventstreamTrigger(trigger.innerTrigger)}`
  }
  return describeEventstreamTrigger(trigger)
}

function describeAction(automation: Automation): string {
  const { action } = automation
  if (action.type === 'webhook') return `webhook → ${action.url}`
  if (action.type === 'module') return `${action.moduleId} module`
  if (action.resourceType === 'scene') return `recall scene ${action.resourceName ?? action.resourceId}`
  return `set ${action.resourceType} ${action.resourceName ?? action.resourceId}`
}

function describeTestSuccess(automation: Automation, moduleLabels: Record<string, string>): string {
  const { action } = automation
  if (action.type === 'webhook') return "✓ Action fired -- check the webhook's target received it."
  if (action.type === 'module') return `✓ Action fired -- check ${moduleLabels[action.moduleId] ?? action.moduleId}.`
  return '✓ Action fired -- check the light/group.'
}

interface AutomationEntryRowProps {
  automation: Automation
  testingId: string | null
  testedId: string | null
  moduleLabels: Record<string, string>
  onToggle: (id: string, enabled: boolean) => Promise<void>
  onTest?: (id: string) => void
  onEdit: (automation: Automation) => void
  onDelete: (automation: Automation) => void
  onRequestApiSandbox: (input: { resource: string; id?: string }) => void
}

function AutomationEntryRow({
  automation,
  testingId,
  testedId,
  moduleLabels,
  onToggle,
  onTest,
  onEdit,
  onDelete,
  onRequestApiSandbox,
}: AutomationEntryRowProps) {
  const isDesktop = useMediaQuery('(min-width: 721px)')

  const switchSlot = (
    <span className="list-row-switch">
      <PowerSwitch on={automation.enabled} onToggle={(next) => onToggle(automation.id, next)} />
    </span>
  )

  const editButton = (
    <button type="button" className="icon-button" aria-label="Edit automation" onClick={() => onEdit(automation)}>
      ✎
    </button>
  )

  const label = <div className="list-row-label">{automation.name}</div>

  const typeBadge = (
    <span className="automation-row-type-badge entry-label-type">({TRIGGER_TYPE_LABELS[automation.trigger.type]})</span>
  )

  const resourceTypeSlot = <span className="automation-row-resource-type">{resourceTypeFor(automation)}</span>

  const idButton = (
    <ResourceIdButton
      resource={automation.hueNative ? 'behavior_instance' : 'automations'}
      id={automation.id}
      onRequestApiSandbox={onRequestApiSandbox}
    />
  )

  const testButton = onTest ? (
    <button type="button" onClick={() => onTest(automation.id)} disabled={testingId === automation.id}>
      {testingId === automation.id ? 'Testing…' : 'Test'}
    </button>
  ) : (
    <span aria-hidden="true" />
  )

  const deleteButton = (
    <button type="button" className="button-danger list-row-remove" onClick={() => onDelete(automation)}>
      Delete
    </button>
  )

  const ruleSummaryText = (
    <>
      if {describeTrigger(automation)} → {describeAction(automation)}
    </>
  )

  const secondaryInfo = (
    <>
      {testedId === automation.id && (
        <p className="automation-test-status automation-test-status-success">{describeTestSuccess(automation, moduleLabels)}</p>
      )}
    </>
  )

  const summary = (
    <>
      <p className="field-hint automation-row-summary">{ruleSummaryText}</p>
      {secondaryInfo}
    </>
  )

  return (
    <div className="list-row-wrap">
      {isDesktop ? (
        <div className="automation-row-grid">
          {switchSlot}
          {editButton}
          {label}
          {resourceTypeSlot}
          <span className="automation-row-summary-inline">{ruleSummaryText}</span>
          {typeBadge}
          {idButton}
          {testButton}
          {deleteButton}
        </div>
      ) : (
        <div className="mobile-row-stack">
          <div className="mobile-row-stack-content">
            <div className="list-row-label-line">
              {switchSlot}
              {editButton}
              {label}
              {typeBadge}
              {resourceTypeFor(automation) && resourceTypeSlot}
            </div>
            {idButton}
            {summary}
            {onTest && testButton}
          </div>
          <button type="button" className="icon-button mobile-row-stack-action" aria-label="Delete" onClick={() => onDelete(automation)}>
            ✕
          </button>
        </div>
      )}
      {isDesktop && secondaryInfo}
    </div>
  )
}

export function AutomationsPanel({
  source,
  onRequestApiSandbox,
  onRequestServiceSettings,
}: {
  source: BridgeSource
  onRequestApiSandbox: (input: { resource: string; id?: string }) => void
  onRequestServiceSettings: () => void
}) {
  const { automations, loading, error, addAutomation, editAutomation, toggleAutomation, removeAutomation, testAutomation } = useAutomations()
  const [activeTab, setActiveTab] = useState<'heyhue' | 'hue' | 'form'>(() => (loadAutomationsTab() === 'hue' ? 'hue' : 'heyhue'))

  const changeTab = (id: 'heyhue' | 'hue') => {
    setActiveTab(id)
    saveAutomationsTab(id)
    setEditingAutomation(null)
  }
  const [editingAutomation, setEditingAutomation] = useState<Automation | null>(null)
  const [deletingAutomation, setDeletingAutomation] = useState<Automation | null>(null)
  const [testingId, setTestingId] = useState<string | null>(null)
  const [testError, setTestError] = useState<string | null>(null)
  const [testedId, setTestedId] = useState<string | null>(null)
  const testedTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [moduleLabels, setModuleLabels] = useState<Record<string, string>>({})

  const [hueAutomations, setHueAutomations] = useState<Automation[]>([])
  const [hueAutomationsLoading, setHueAutomationsLoading] = useState(true)
  const [hueAutomationsError, setHueAutomationsError] = useState<string | null>(null)
  const [hueNoticeDismissed, setHueNoticeDismissed] = useState(loadAutomationsHueNativeNoticeDismissed)

  const refetchHueAutomations = useCallback(async () => {
    setHueAutomationsLoading(true)
    try {
      const bridgeId = await getCurrentBridgeId(source)
      setHueAutomations(await listHueScheduleAutomations(source, bridgeId))
      setHueAutomationsError(null)
    } catch (err) {
      setHueAutomationsError(err instanceof Error ? err.message : "Failed to load the bridge's own automations.")
    } finally {
      setHueAutomationsLoading(false)
    }
  }, [source])

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- fetching the bridge's own automations on mount is intentional here
    void refetchHueAutomations()
  }, [refetchHueAutomations])

  useEffect(() => {
    listActionModules()
      .then((modules) => setModuleLabels(Object.fromEntries(modules.map((module) => [module.id, module.label]))))
      .catch(() => {})
  }, [])

  useEffect(() => () => {
    if (testedTimeoutRef.current) clearTimeout(testedTimeoutRef.current)
  }, [])

  const handleTest = async (id: string) => {
    setTestingId(id)
    setTestError(null)
    if (testedTimeoutRef.current) clearTimeout(testedTimeoutRef.current)
    setTestedId(null)
    try {
      await testAutomation(id)
      setTestedId(id)
      testedTimeoutRef.current = setTimeout(() => setTestedId(null), 8000)
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Test failed.')
    } finally {
      setTestingId(null)
    }
  }

  const handleAdd = () => {
    setEditingAutomation(null)
    setActiveTab('form')
  }

  const handleEdit = (automation: Automation) => {
    setEditingAutomation(automation)
    setActiveTab('form')
  }

  const handleCloseForm = () => {
    changeTab(editingAutomation?.hueNative ? 'hue' : 'heyhue')
  }

  const handleConfirmDelete = async () => {
    if (!deletingAutomation) return
    const wasEditing = editingAutomation?.id === deletingAutomation.id
    if (deletingAutomation.hueNative) {
      await deleteHueAutomationInstance(source, deletingAutomation.id)
      await refetchHueAutomations()
    } else {
      await removeAutomation(deletingAutomation.id)
    }
    if (wasEditing) handleCloseForm()
  }

  const handleToggleHueAutomation = async (id: string, enabled: boolean) => {
    await setHueAutomationEnabled(source, id, enabled)
    await refetchHueAutomations()
  }

  const handleFormSubmit = async (input: AutomationInput) => {
    const scenes = await getBridgeScenes(source)
    const hueConfiguration = buildHueScheduleConfiguration(input, scenes)
    if (hueConfiguration) {
      if (editingAutomation?.hueNative) {
        await setHueScheduleInstance(source, editingAutomation.id, input.name, input.enabled ?? true, hueConfiguration)
      } else {
        if (editingAutomation) await removeAutomation(editingAutomation.id)
        await createHueScheduleInstance(source, input.name, input.enabled ?? true, hueConfiguration)
      }
      await refetchHueAutomations()
      return
    }
    if (editingAutomation?.hueNative) {
      await deleteHueAutomationInstance(source, editingAutomation.id)
      await refetchHueAutomations()
      await addAutomation(input)
      return
    }
    if (editingAutomation) await editAutomation(editingAutomation.id, input)
    else await addAutomation(input)
  }

  const handleDismissHueNotice = () => {
    dismissAutomationsHueNativeNotice()
    setHueNoticeDismissed(true)
  }

  return (
    <div>
      {loading && automations.length === 0 && <p role="status">Loading automations…</p>}
      {error && <p role="alert">{error}</p>}
      {testError && <p role="alert">{testError}</p>}

      <div className="box-tabs">
        <button type="button" className={activeTab === 'heyhue' ? 'active' : undefined} onClick={() => changeTab('heyhue')}>
          HeyHue
        </button>
        <button type="button" className={activeTab === 'hue' ? 'active' : undefined} onClick={() => changeTab('hue')}>
          Hue
        </button>
        <button
          type="button"
          className={activeTab === 'form' ? 'active' : undefined}
          onClick={() => {
            if (activeTab !== 'form') handleAdd()
          }}
        >
          {editingAutomation ? `Editing: ${editingAutomation.name}` : 'Add automation'}
        </button>
        {!hueNoticeDismissed && (
          <div className="automations-notice">
            <MarqueeText text="These are two different kinds of automations -- HeyHue's own just offers more." />
            <button type="button" className="icon-button automations-notice-dismiss" aria-label="Dismiss" onClick={handleDismissHueNotice}>
              ✕
            </button>
          </div>
        )}
      </div>

      {activeTab === 'heyhue' && (
        <div className="content-box">
          {automations.map((automation) => (
            <AutomationEntryRow
              key={automation.id}
              automation={automation}
              testingId={testingId}
              testedId={testedId}
              moduleLabels={moduleLabels}
              onToggle={toggleAutomation}
              onTest={(id) => void handleTest(id)}
              onEdit={handleEdit}
              onDelete={setDeletingAutomation}
              onRequestApiSandbox={onRequestApiSandbox}
            />
          ))}
          {!loading && automations.length === 0 && <p className="entry-notice entry-notice-neutral">No automations yet.</p>}
        </div>
      )}

      {activeTab === 'hue' && (
        <div className="content-box">
          {hueAutomationsLoading && hueAutomations.length === 0 && <p role="status">Loading…</p>}
          {hueAutomationsError && <p role="alert">{hueAutomationsError}</p>}
          {hueAutomations.map((automation) => (
            <AutomationEntryRow
              key={automation.id}
              automation={automation}
              testingId={testingId}
              testedId={testedId}
              moduleLabels={moduleLabels}
              onToggle={handleToggleHueAutomation}
              onEdit={handleEdit}
              onDelete={setDeletingAutomation}
              onRequestApiSandbox={onRequestApiSandbox}
            />
          ))}
          {!hueAutomationsLoading && !hueAutomationsError && hueAutomations.length === 0 && (
            <p className="entry-notice entry-notice-neutral">No automations yet.</p>
          )}
        </div>
      )}

      {activeTab === 'form' && (
        <div className="content-box">
          <AutomationForm
            source={source}
            editing={editingAutomation}
            onClose={handleCloseForm}
            onRequestServiceSettings={onRequestServiceSettings}
            onSubmit={handleFormSubmit}
            onRequestDelete={editingAutomation ? () => setDeletingAutomation(editingAutomation) : undefined}
          />
        </div>
      )}

      <DeleteAutomationDialog
        open={deletingAutomation !== null}
        automationName={deletingAutomation?.name ?? ''}
        onCancel={() => setDeletingAutomation(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  )
}
