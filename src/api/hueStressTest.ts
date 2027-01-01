import { SERVER_URL } from './hueRemote'

export interface StressTestEndpoint {
  resource: string
  status: 'untested' | 'tested'
  bestSurvivedRatePerMinute: number | null
  diedAtRatePerMinute: number | null
  diedStatus: number | null
  lastRunId: string | null
  lastTestedAt: number | null
}

export interface StressTestStage {
  id: string
  runId: string
  stageIndex: number
  ratePerMinute: number
  requestsSent: number
  requestsSucceeded: number
  requestsFailed: number
  avgResponseBytes: number | null
  minResponseBytes: number | null
  maxResponseBytes: number | null
  actualDurationMs: number
  diedStatus: number | null
}

export interface StressTestRun {
  id: string
  bridgeId: string
  resource: string
  startRatePerMinute: number
  stageMinutes: number
  maxStages: number
  outcome: 'running' | 'died' | 'survived' | 'stopped'
  diedStatus: number | null
  startedAt: number
  endedAt: number | null
  stages: StressTestStage[]
}

export async function listStressTestEndpoints(): Promise<StressTestEndpoint[]> {
  const res = await fetch(`${SERVER_URL}/stress-test/endpoints`)
  if (!res.ok) throw new Error(`Failed to load stress-test endpoints: ${res.status}`)
  const { endpoints } = await res.json()
  return endpoints
}

export async function getActiveStressTestRun(): Promise<StressTestRun | null> {
  const res = await fetch(`${SERVER_URL}/stress-test/active`)
  if (!res.ok) throw new Error(`Failed to load active stress test: ${res.status}`)
  const { active } = await res.json()
  return active
}

export async function getLatestStressTestRun(resource: string): Promise<StressTestRun | null> {
  const res = await fetch(`${SERVER_URL}/stress-test/runs/${encodeURIComponent(resource)}`)
  if (!res.ok) throw new Error(`Failed to load stress-test run: ${res.status}`)
  const { run } = await res.json()
  return run
}

export async function startStressTest(input: {
  bridgeId: string
  resource: string
  startRatePerMinute: number
  stageMinutes: number
  maxStages: number
}): Promise<string> {
  const res = await fetch(`${SERVER_URL}/stress-test/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  const body = await res.json()
  if (!res.ok) throw new Error(body.error ?? `Failed to start stress test: ${res.status}`)
  return body.runId
}

export async function stopStressTest(): Promise<void> {
  const res = await fetch(`${SERVER_URL}/stress-test/stop`, { method: 'POST' })
  if (!res.ok) throw new Error(`Failed to stop stress test: ${res.status}`)
}
