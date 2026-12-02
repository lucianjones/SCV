import { guestSideLabel } from '~/lib/constants/guest'
import { householdSide } from '~/lib/households/household-side'

describe('householdSide', () => {
  it('is null when no one has a side', () => {
    expect(householdSide([{ side: null }, {}, { side: undefined }])).toBeNull()
    expect(householdSide([])).toBeNull()
  })

  it('is the shared side when everyone who has one agrees, ignoring guests without one', () => {
    expect(householdSide([{ side: 'BRIDE' }, { side: 'BRIDE' }])).toBe('BRIDE')
    expect(householdSide([{ side: 'GROOM' }, { side: null }])).toBe('GROOM')
  })

  it('is MIXED when the household spans both sides', () => {
    expect(householdSide([{ side: 'BRIDE' }, { side: 'GROOM' }])).toBe('MIXED')
  })
})

describe('guestSideLabel', () => {
  it('labels each side and returns nothing for no side', () => {
    expect(guestSideLabel('BRIDE')).toBe("Bride's")
    expect(guestSideLabel('GROOM')).toBe("Groom's")
    expect(guestSideLabel(null)).toBe('')
    expect(guestSideLabel(undefined)).toBe('')
  })
})
