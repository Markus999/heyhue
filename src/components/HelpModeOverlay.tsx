import { useEffect, useState } from 'react'
import { HELP_TEXT } from '../lib/helpText'

interface HelpRect {
  key: string
  top: number
  left: number
  width: number
  height: number
}

const PAD = 4

function useHelpRects(active: boolean): HelpRect[] {
  const [rects, setRects] = useState<HelpRect[]>([])

  useEffect(() => {
    if (!active) {
      // oxlint-disable-next-line react/set-state-in-effect -- clearing rects on deactivation is intentional here
      setRects([])
      return
    }

    const recompute = () => {
      const candidates = document.querySelectorAll<HTMLElement>('[name], [data-help-key]')
      const next: HelpRect[] = []
      for (const el of candidates) {
        const key = el.dataset.helpKey ?? el.getAttribute('name')
        if (!key || !(key in HELP_TEXT)) continue
        const r = el.getBoundingClientRect()
        if (r.width === 0 && r.height === 0) continue
        next.push({ key, top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 })
      }
      setRects(next)
    }

    recompute()
    window.addEventListener('resize', recompute)
    window.addEventListener('scroll', recompute, { capture: true })
    return () => {
      window.removeEventListener('resize', recompute)
      window.removeEventListener('scroll', recompute, { capture: true })
    }
  }, [active])

  return rects
}

export function HelpModeOverlay({ active, onClose }: { active: boolean; onClose: () => void }) {
  const rects = useHelpRects(active)
  const [selectedKey, setSelectedKey] = useState<string | null>(null)

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- clearing the open explanation on deactivation is intentional here
    if (!active) setSelectedKey(null)
  }, [active])

  useEffect(() => {
    if (!active) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [active, onClose])

  if (!active) return null

  return (
    <>
      <svg className="help-mode-mask-svg" aria-hidden="true">
        <defs>
          <mask id="help-mode-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%">
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            {rects.map((r, i) => (
              <rect key={i} x={r.left} y={r.top} width={r.width} height={r.height} rx="6" fill="black" />
            ))}
          </mask>
        </defs>
        <rect x="0" y="0" width="100%" height="100%" className="help-mode-dim" mask="url(#help-mode-mask)" />
      </svg>

      <div className="help-mode-banner">
        Tap a highlighted field to learn more -- tap anywhere else (or press Esc) to close.
      </div>

      <div className="help-mode-click-catcher" onClick={onClose} />

      {rects.map((r, i) => (
        <button
          key={i}
          type="button"
          className="help-mode-hole-hit"
          style={{ top: r.top, left: r.left, width: r.width, height: r.height }}
          aria-label="Show explanation"
          onClick={(e) => {
            e.stopPropagation()
            setSelectedKey(r.key)
          }}
        />
      ))}

      {selectedKey && (
        <div className="help-mode-explanation" onClick={(e) => e.stopPropagation()}>
          <p>{HELP_TEXT[selectedKey]}</p>
          <div className="dialog-actions">
            <button type="button" onClick={() => setSelectedKey(null)}>
              Back
            </button>
          </div>
        </div>
      )}
    </>
  )
}
