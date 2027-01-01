interface CanvasToolbarProps {
  onZoomOut: () => void
  onZoomIn: () => void
  onResetZoom: () => void
  resetZoomDisabled: boolean
  tvMode: boolean
  onToggleTvMode: () => void
  view3D: boolean
  onToggleView3D: () => void
  viewOptionsActive: boolean
  onOpenViewOptions: () => void
}

export function CanvasToolbar({
  onZoomOut,
  onZoomIn,
  onResetZoom,
  resetZoomDisabled,
  tvMode,
  onToggleTvMode,
  view3D,
  onToggleView3D,
  viewOptionsActive,
  onOpenViewOptions,
}: CanvasToolbarProps) {
  return (
    <div className="canvas-toolbar">
      <button type="button" onClick={onZoomOut} aria-label="Zoom out">
        −
      </button>
      <button type="button" onClick={onResetZoom} disabled={resetZoomDisabled}>
        Reset
      </button>
      <button type="button" onClick={onZoomIn} aria-label="Zoom in">
        +
      </button>
      <span className="canvas-toolbar-divider" aria-hidden="true" />
      <button type="button" className={tvMode ? 'active' : undefined} aria-pressed={tvMode} onClick={onToggleTvMode}>
        TV
      </button>
      <span className="canvas-toolbar-divider" aria-hidden="true" />
      <button type="button" className={view3D ? 'active' : undefined} aria-pressed={view3D} onClick={onToggleView3D}>
        3D
      </button>
      <span className="canvas-toolbar-divider" aria-hidden="true" />
      <button type="button" className={viewOptionsActive ? 'active' : undefined} aria-pressed={viewOptionsActive} onClick={onOpenViewOptions}>
        ✎
      </button>
    </div>
  )
}
