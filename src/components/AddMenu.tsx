import { useAddMenu } from '../hooks/useAddMenu'

interface AddMenuProps {
  bridgeRoomsReady: boolean
  currentBridgeId: string | null | undefined
  selectedRoomId: string | null
  onAddRoom: () => void
  onAddFloor: () => void
  onAddFixture: (roomId: string) => void
}

export function AddMenu({ bridgeRoomsReady, currentBridgeId, selectedRoomId, onAddRoom, onAddFloor, onAddFixture }: AddMenuProps) {
  const { addMenuOpen, setAddMenuOpen, addMenuRef } = useAddMenu()

  return (
    <div className="add-menu" ref={addMenuRef}>
      <button type="button" aria-expanded={addMenuOpen} disabled={!bridgeRoomsReady} onClick={() => setAddMenuOpen((v) => !v)}>
        Add ▾
      </button>
      {addMenuOpen && (
        <div className="add-menu-list">
          <button
            type="button"
            onClick={() => {
              setAddMenuOpen(false)
              onAddRoom()
            }}
          >
            Room
          </button>
          <button
            type="button"
            disabled={!currentBridgeId}
            onClick={() => {
              setAddMenuOpen(false)
              onAddFloor()
            }}
          >
            Floor
          </button>
          {selectedRoomId && (
            <button
              type="button"
              onClick={() => {
                setAddMenuOpen(false)
                onAddFixture(selectedRoomId)
              }}
            >
              Fixture
            </button>
          )}
        </div>
      )}
    </div>
  )
}
