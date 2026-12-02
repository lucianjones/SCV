import type { GuestSide } from '~/lib/constants/guest'

/**
 * A household's side, derived from its guests: BRIDE or GROOM when everyone who has a side agrees,
 * MIXED when they differ, and null when no one has a side set.
 */
export const householdSide = (
  guests: Array<{ side?: GuestSide | null }>
): GuestSide | 'MIXED' | null => {
  const sides = new Set(guests.map((guest) => guest.side).filter(Boolean) as GuestSide[])
  if (sides.size === 0) return null
  if (sides.size > 1) return 'MIXED'
  return [...sides][0] ?? null
}
