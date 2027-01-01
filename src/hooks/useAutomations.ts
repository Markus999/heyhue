import { useCallback, useEffect, useState } from 'react'
import * as automationsApi from '../api/hueAutomations'
import type { Automation, AutomationInput } from '../api/hueAutomations'

export function useAutomations() {
  const [automations, setAutomations] = useState<Automation[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refetch = useCallback(async () => {
    setLoading(true)
    try {
      setAutomations(await automationsApi.listAutomations())
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load automations.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- fetching the automation list on mount is intentional here
    void refetch()
  }, [refetch])

  const addAutomation = useCallback(
    async (input: AutomationInput) => {
      await automationsApi.createAutomation(input)
      await refetch()
    },
    [refetch],
  )

  const toggleAutomation = useCallback(
    async (id: string, enabled: boolean) => {
      await automationsApi.setAutomationEnabled(id, enabled)
      await refetch()
    },
    [refetch],
  )

  const removeAutomation = useCallback(
    async (id: string) => {
      await automationsApi.deleteAutomation(id)
      await refetch()
    },
    [refetch],
  )

  const editAutomation = useCallback(
    async (id: string, input: AutomationInput) => {
      await automationsApi.updateAutomation(id, input)
      await refetch()
    },
    [refetch],
  )

  return {
    automations,
    loading,
    error,
    addAutomation,
    editAutomation,
    toggleAutomation,
    removeAutomation,
    testAutomation: automationsApi.testAutomation,
  }
}
