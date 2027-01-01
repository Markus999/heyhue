import { lengthUnitLabel, metersToDisplayValue } from '../lib/units'
import { RULER_THICKNESS_PX } from '../lib/overviewRuler'
import type { UnitSystem } from '../lib/storage'

interface OverviewRulersProps {
  horizontalTicks: { meters: number; pos: number }[]
  verticalTicks: { meters: number; pos: number }[]
  unitSystem: UnitSystem
}

export function OverviewRulers({ horizontalTicks, verticalTicks, unitSystem }: OverviewRulersProps) {
  return (
    <>
      <div className="layout-ruler layout-ruler-top" style={{ height: RULER_THICKNESS_PX }}>
        {horizontalTicks.map((tick) => (
          <div key={tick.meters} className="layout-ruler-tick" style={{ left: tick.pos }}>
            <span className="layout-ruler-tick-mark" />
            <span className="layout-ruler-tick-label">
              {Math.round(metersToDisplayValue(tick.meters, unitSystem) * 100) / 100}
              {lengthUnitLabel(unitSystem)}
            </span>
          </div>
        ))}
      </div>
      <div className="layout-ruler layout-ruler-left" style={{ width: RULER_THICKNESS_PX }}>
        {verticalTicks.map((tick) => (
          <div key={tick.meters} className="layout-ruler-tick" style={{ top: tick.pos }}>
            <span className="layout-ruler-tick-mark" />
            <span className="layout-ruler-tick-label">
              {Math.round(metersToDisplayValue(tick.meters, unitSystem) * 100) / 100}
              {lengthUnitLabel(unitSystem)}
            </span>
          </div>
        ))}
      </div>
    </>
  )
}
