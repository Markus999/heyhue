import { useState } from 'react'
import type { DeviceCategory } from '../lib/deviceCategory'
import {
  loadOverviewViewOptionsHiddenCategories,
  loadOverviewViewOptionsHideFixtures,
  loadOverviewViewOptionsHideRoomNames,
  loadOverviewViewOptionsHideTemperature,
  loadOverviewViewOptionsHideWalls,
  saveOverviewViewOptionsHiddenCategories,
  saveOverviewViewOptionsHideFixtures,
  saveOverviewViewOptionsHideRoomNames,
  saveOverviewViewOptionsHideTemperature,
  saveOverviewViewOptionsHideWalls,
} from '../lib/storage'

export function useOverviewViewOptionsPrefs() {
  const [viewOptionsOpen, setViewOptionsOpen] = useState(false)
  const [hiddenCategories, setHiddenCategories] = useState<Set<DeviceCategory>>(() => new Set(loadOverviewViewOptionsHiddenCategories()))
  const [hideWalls, setHideWalls] = useState(loadOverviewViewOptionsHideWalls)
  const [hideFixtures, setHideFixtures] = useState(loadOverviewViewOptionsHideFixtures)
  const [hideRoomNames, setHideRoomNames] = useState(loadOverviewViewOptionsHideRoomNames)
  const [hideTemperature, setHideTemperature] = useState(loadOverviewViewOptionsHideTemperature)

  const toggleViewOptionsCategory = (category: DeviceCategory) => {
    setHiddenCategories((prev) => {
      const next = new Set(prev)
      if (next.has(category)) next.delete(category)
      else next.add(category)
      saveOverviewViewOptionsHiddenCategories([...next])
      return next
    })
  }

  const toggleViewOptionsWalls = () => {
    setHideWalls((prev) => {
      const next = !prev
      saveOverviewViewOptionsHideWalls(next)
      return next
    })
  }

  const toggleViewOptionsFixtures = () => {
    setHideFixtures((prev) => {
      const next = !prev
      saveOverviewViewOptionsHideFixtures(next)
      return next
    })
  }

  const toggleViewOptionsRoomNames = () => {
    setHideRoomNames((prev) => {
      const next = !prev
      saveOverviewViewOptionsHideRoomNames(next)
      return next
    })
  }

  const toggleViewOptionsTemperature = () => {
    setHideTemperature((prev) => {
      const next = !prev
      saveOverviewViewOptionsHideTemperature(next)
      return next
    })
  }

  return {
    viewOptionsOpen,
    setViewOptionsOpen,
    hiddenCategories,
    hideWalls,
    hideFixtures,
    hideRoomNames,
    hideTemperature,
    toggleViewOptionsCategory,
    toggleViewOptionsWalls,
    toggleViewOptionsFixtures,
    toggleViewOptionsRoomNames,
    toggleViewOptionsTemperature,
  }
}
