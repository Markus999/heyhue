import type { Floor } from '../api/hueFloors'
import { RULER_THICKNESS_PX } from '../lib/overviewRuler'

interface FloorSwitcherProps {
  floorNumbers: number[]
  floors: Floor[] | null
  currentFloorId: string | null
  tvMode: boolean
  onSwitchFloor: (floorId: string | null) => void
}

export function FloorSwitcher({ floorNumbers, floors, currentFloorId, tvMode, onSwitchFloor }: FloorSwitcherProps) {
  if (floorNumbers.length <= 1) return null

  return (
    <div
      className="layout-floor-stack"
      style={{
        top: tvMode ? 8 : RULER_THICKNESS_PX + 8,
        left: tvMode ? 8 : RULER_THICKNESS_PX + 8,
      }}
    >
      <span className="layout-floor-stack-label">Floor</span>
      {floorNumbers.map((num) => {
        const floorId = num === 0 ? null : (floors ?? []).find((f) => f.floorNumber === num)?.id ?? null
        const isCurrent = floorId === currentFloorId
        return (
          <button
            key={num}
            type="button"
            className={`layout-floor-badge${isCurrent ? ' active' : ''}`}
            aria-current={isCurrent}
            title={`Floor ${num}`}
            onClick={() => onSwitchFloor(floorId)}
          >
            {num}
          </button>
        )
      })}
    </div>
  )
}
