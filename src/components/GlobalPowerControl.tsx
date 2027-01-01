import { PowerSwitch } from './PowerSwitch'
import { RULER_THICKNESS_PX } from '../lib/overviewRuler'

interface GlobalPowerControlProps {
  tvMode: boolean
  globalIsOn: boolean
  onToggle: (on: boolean) => Promise<void>
}

export function GlobalPowerControl({ tvMode, globalIsOn, onToggle }: GlobalPowerControlProps) {
  return (
    <div className="global-power-stack" style={{ top: tvMode ? 8 : RULER_THICKNESS_PX + 8 }}>
      <div className="global-power-control" title="Turn all lights on/off">
        <span>All lights</span>
        <PowerSwitch on={globalIsOn} onToggle={onToggle} />
      </div>
    </div>
  )
}
