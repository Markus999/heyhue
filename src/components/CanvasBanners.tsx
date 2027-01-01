import { RULER_THICKNESS_PX } from '../lib/overviewRuler'

interface CanvasBannersProps {
  isDesktop: boolean
  tvMode: boolean
  editMode: boolean
  fixtureDraftRoomId: string | null
  onCancelFixtureDraft: () => void
  shapeEditRoomId: string | null
}

export function CanvasBanners({ isDesktop, tvMode, editMode, fixtureDraftRoomId, onCancelFixtureDraft, shapeEditRoomId }: CanvasBannersProps) {
  return (
    <>
      {isDesktop && editMode && !fixtureDraftRoomId && (
        <div className="layout-edit-mode-banner" style={{ top: tvMode ? 8 : RULER_THICKNESS_PX + 8 }}>
          Layout unlocked -- rooms can be moved
        </div>
      )}

      {isDesktop && fixtureDraftRoomId && (
        <div className="layout-fixture-picking-banner" style={{ top: tvMode ? 8 : RULER_THICKNESS_PX + 8 }}>
          Click lights to add to the fixture
          <button type="button" onClick={onCancelFixtureDraft}>
            Cancel
          </button>
        </div>
      )}

      {shapeEditRoomId && (
        <div className="layout-shape-edit-legend">
          <span>
            <kbd>Shift</kbd> 45° angle
          </span>
          <span>
            <kbd>Alt</kbd> free move
          </span>
        </div>
      )}
    </>
  )
}
