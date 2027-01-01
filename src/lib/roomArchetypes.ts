export const ROOM_ARCHETYPES = [
  'living_room',
  'kitchen',
  'dining',
  'bedroom',
  'kids_bedroom',
  'bathroom',
  'nursery',
  'recreation',
  'office',
  'gym',
  'hallway',
  'toilet',
  'front_door',
  'garage',
  'terrace',
  'garden',
  'driveway',
  'carport',
  'home',
  'downstairs',
  'upstairs',
  'top_floor',
  'attic',
  'guest_room',
  'staircase',
  'lounge',
  'man_cave',
  'computer',
  'studio',
  'music',
  'tv',
  'reading',
  'closet',
  'storage',
  'laundry_room',
  'balcony',
  'porch',
  'barbecue',
  'pool',
  'other',
] as const

export type RoomArchetype = (typeof ROOM_ARCHETYPES)[number]

const LABEL_OVERRIDES: Partial<Record<RoomArchetype, string>> = {
  tv: 'TV',
}

function labelFor(archetype: RoomArchetype): string {
  const override = LABEL_OVERRIDES[archetype]
  if (override) return override
  const spaced = archetype.replace(/_/g, ' ')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

export const ROOM_ARCHETYPE_LABELS: Record<RoomArchetype, string> = Object.fromEntries(
  ROOM_ARCHETYPES.map((archetype) => [archetype, labelFor(archetype)]),
) as Record<RoomArchetype, string>
