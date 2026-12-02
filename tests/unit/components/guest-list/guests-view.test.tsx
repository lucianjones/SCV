import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { toast } from 'sonner'
import GuestsView from '~/components/guest-list/guests-view'
import type { HouseholdWithGuests } from '~/server/application/dashboard/dashboard.types'

const mockToggleGuestForm = jest.fn()
const mockRefresh = jest.fn()
const mockHouseholdUpdateMutate = jest.fn()
const mockBulkDeleteMutate = jest.fn()
const mockBulkEmailMutate = jest.fn()
const mockBulkSetSideMutate = jest.fn()
const mockDashboardInvalidate = jest.fn()
let shouldMutationFail = false
let mutationError: unknown
let deferMutationResolution = false
let pendingMutationSuccess: (() => void) | undefined

jest.mock('sonner', () => ({
  toast: { success: jest.fn(), error: jest.fn(), warning: jest.fn() },
}))

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    refresh: mockRefresh,
  }),
}))

jest.mock('~/components/contexts/guest-form-context', () => ({
  useToggleGuestForm: () => mockToggleGuestForm,
}))

jest.mock('~/components/contexts/event-form-context', () => ({
  useToggleEventForm: () => jest.fn(),
}))

jest.mock('~/components/guest-list/tag-input', () => ({
  TagInput: ({ ariaLabel }: { ariaLabel: string }) => <div data-testid={ariaLabel} />,
}))

jest.mock('~/components/hooks', () => {
  const React = require('react')
  return {
    useOuterClick: () => React.createRef(),
  }
})

jest.mock('~/components/ui/select', () => {
  const _React = require('react')
  return {
    Select: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    SelectTrigger: ({
      children,
      'aria-label': ariaLabel,
    }: {
      children: React.ReactNode
      'aria-label'?: string
    }) => (
      <button type='button' aria-label={ariaLabel}>
        {children}
      </button>
    ),
    SelectValue: () => <span />,
    SelectContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    SelectItem: ({ children }: { children: React.ReactNode; value: string }) => (
      <div>{children}</div>
    ),
  }
})

let mockTagsData: Array<{ id: string; name: string; color?: string | null }> = []

jest.mock('~/trpc/react', () => ({
  api: {
    useUtils: () => ({
      dashboard: {
        getForActiveWorkspace: {
          invalidate: (...args: unknown[]) => mockDashboardInvalidate(...args),
        },
      },
      event: {
        getAllByUserIdWithStats: {
          invalidate: jest.fn(),
        },
      },
      communicationLog: {
        getByHouseholdId: {
          invalidate: jest.fn(),
        },
      },
    }),
    guestTag: {
      getAll: {
        useQuery: () => ({ data: mockTagsData, refetch: jest.fn() }),
      },
      create: {
        useMutation: () => ({ mutate: jest.fn() }),
      },
    },
    communicationLog: {
      getByHouseholdId: {
        useQuery: () => ({ data: [] }),
      },
      addNote: {
        useMutation: () => ({ mutate: jest.fn() }),
      },
      deleteNote: {
        useMutation: () => ({ mutate: jest.fn() }),
      },
    },
    household: {
      update: {
        useMutation: () => ({
          mutate: (
            payload: unknown,
            options?: {
              onSuccess?: () => void
              onError?: (error?: unknown) => void
            }
          ) => {
            mockHouseholdUpdateMutate(payload)

            const resolveSuccess = () => options?.onSuccess?.()
            const resolveError = () => options?.onError?.(mutationError)

            if (deferMutationResolution) {
              pendingMutationSuccess = resolveSuccess
              return
            }

            if (shouldMutationFail) {
              resolveError()
              return
            }

            resolveSuccess()
          },
          isPending: false,
        }),
      },
      bulkDelete: {
        useMutation: () => ({
          mutate: (
            payload: unknown,
            options?: { onSuccess?: (data: { deleted: number }) => void }
          ) => {
            mockBulkDeleteMutate(payload)
            options?.onSuccess?.({
              deleted: (payload as { householdIds: string[] }).householdIds.length,
            })
          },
          isPending: false,
          reset: jest.fn(),
          error: null,
        }),
      },
      bulkSetSide: {
        useMutation: () => ({
          mutate: (
            payload: unknown,
            options?: { onSuccess?: (data: { updatedGuests: number }) => void }
          ) => {
            mockBulkSetSideMutate(payload)
            options?.onSuccess?.({ updatedGuests: 3 })
          },
          isPending: false,
        }),
      },
      delete: {
        useMutation: () => ({
          mutate: (
            _payload: unknown,
            options?: {
              onSuccess?: () => void
              onError?: () => void
            }
          ) => {
            options?.onSuccess?.()
          },
          isPending: false,
        }),
      },
    },
    invitation: {
      update: {
        useMutation: () => ({ mutate: jest.fn(), isPending: false }),
      },
    },
    householdInvite: {
      generateLink: {
        useMutation: () => ({
          mutateAsync: jest
            .fn()
            .mockResolvedValue({ url: 'http://localhost:3000/save-the-date/token' }),
          isPending: false,
        }),
      },
      sendSaveTheDateEmailsToHouseholds: {
        useMutation: () => ({
          mutate: (payload: unknown) => mockBulkEmailMutate(payload),
          isPending: false,
          reset: jest.fn(),
          data: undefined,
          error: null,
        }),
      },
      sendSaveTheDateEmailToHousehold: {
        useMutation: () => ({
          mutateAsync: jest.fn().mockResolvedValue({ email: 'jane@example.com' }),
          isPending: false,
        }),
      },
      regenerateLink: {
        useMutation: () => ({
          mutateAsync: jest
            .fn()
            .mockResolvedValue({ url: 'http://localhost:3000/save-the-date/new-token' }),
          isPending: false,
        }),
      },
    },
    website: {
      getByUserId: {
        useQuery: () => ({ data: { subUrl: 'janeandjohn' } }),
      },
    },
    question: {
      getAnswersByHousehold: {
        useQuery: () => ({ data: [], isLoading: false }),
      },
    },
  },
}))

const events = [
  {
    id: 'event-1',
    name: 'Wedding Day',
    date: new Date('2026-06-01T00:00:00.000Z'),
    startTime: null,
    endTime: null,
    venue: null,
    attire: null,
    description: null,
    weddingId: 'wedding-1',
    questions: [],
  },
  {
    id: 'event-2',
    name: 'Welcome Party',
    date: new Date('2026-05-31T00:00:00.000Z'),
    startTime: null,
    endTime: null,
    venue: null,
    attire: null,
    description: null,
    weddingId: 'wedding-1',
    questions: [],
  },
]

const households: HouseholdWithGuests[] = [
  {
    id: 'household-1',
    weddingId: 'wedding-1',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    address1: '123 Main St',
    address2: null,
    city: 'Austin',
    state: 'TX',
    zipCode: '73301',
    country: 'US',
    notes: 'Vegetarian meals only',
    guests: [
      {
        id: 1,
        firstName: 'Alex',
        lastName: 'Rivera',
        email: 'alex@example.com',
        phone: '+12025550111',
        householdId: 'household-1',
        weddingId: 'wedding-1',
        isPrimaryContact: true,
        ageGroup: 'ADULT',
        guestTags: [{ tagId: 'family' }],
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
        invitations: [
          {
            id: 'inv-1',
            weddingId: 'wedding-1',
            guestId: 1,
            eventId: 'event-1',
            rsvp: 'Attending',
            dietaryRestrictions: null,
            submittedBy: null,
            submittedAt: null,
            invitedAt: new Date('2026-01-01T00:00:00.000Z'),
            createdAt: new Date('2026-01-01T00:00:00.000Z'),
            updatedAt: new Date('2026-01-01T00:00:00.000Z'),
          },
          {
            id: 'inv-2',
            weddingId: 'wedding-1',
            guestId: 1,
            eventId: 'event-2',
            rsvp: 'Invited',
            dietaryRestrictions: null,
            submittedBy: null,
            submittedAt: null,
            invitedAt: new Date('2026-01-01T00:00:00.000Z'),
            createdAt: new Date('2026-01-01T00:00:00.000Z'),
            updatedAt: new Date('2026-01-01T00:00:00.000Z'),
          },
        ],
      },
      {
        id: 2,
        firstName: 'Jamie',
        lastName: 'Rivera',
        email: null,
        phone: null,
        householdId: 'household-1',
        weddingId: 'wedding-1',
        isPrimaryContact: false,
        ageGroup: 'ADULT',
        guestTags: [],
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
        invitations: [
          {
            id: 'inv-3',
            weddingId: 'wedding-1',
            guestId: 2,
            eventId: 'event-1',
            rsvp: 'Declined',
            dietaryRestrictions: null,
            submittedBy: null,
            submittedAt: null,
            invitedAt: new Date('2026-01-01T00:00:00.000Z'),
            createdAt: new Date('2026-01-01T00:00:00.000Z'),
            updatedAt: new Date('2026-01-01T00:00:00.000Z'),
          },
        ],
      },
    ],
    gifts: [
      {
        id: 'gift-1',
        householdId: 'household-1',
        eventId: 'event-1',
        weddingId: 'wedding-1',
        thankyou: false,
        description: 'Toaster',
        event: { name: 'Wedding Day' },
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      },
      {
        id: 'gift-2',
        householdId: 'household-1',
        eventId: 'event-2',
        weddingId: 'wedding-1',
        thankyou: true,
        description: 'Wine',
        event: { name: 'Welcome Party' },
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    ],
  },
]

const householdsWithSecondFamily: HouseholdWithGuests[] = [
  ...households,
  {
    id: 'household-2',
    weddingId: 'wedding-1',
    createdAt: new Date('2026-01-02T00:00:00.000Z'),
    updatedAt: new Date('2026-01-02T00:00:00.000Z'),
    address1: null,
    address2: null,
    city: 'Dallas',
    state: 'TX',
    zipCode: null,
    country: 'US',
    notes: null,
    guests: [
      {
        id: 3,
        firstName: 'Brooke',
        lastName: 'Chen',
        email: 'brooke@example.com',
        phone: null,
        householdId: 'household-2',
        weddingId: 'wedding-1',
        isPrimaryContact: true,
        ageGroup: 'ADULT',
        guestTags: [],
        createdAt: new Date('2026-01-02T00:00:00.000Z'),
        updatedAt: new Date('2026-01-02T00:00:00.000Z'),
        invitations: [
          {
            id: 'inv-4',
            weddingId: 'wedding-1',
            guestId: 3,
            eventId: 'event-1',
            rsvp: 'Invited',
            dietaryRestrictions: null,
            submittedBy: null,
            submittedAt: null,
            invitedAt: new Date('2026-01-02T00:00:00.000Z'),
            createdAt: new Date('2026-01-02T00:00:00.000Z'),
            updatedAt: new Date('2026-01-02T00:00:00.000Z'),
          },
        ],
      },
    ],
    gifts: [],
  },
]

const householdsWithFilteredGuests: {
  displayed: HouseholdWithGuests[]
  canonical: HouseholdWithGuests[]
} = {
  displayed: [
    {
      ...households[0],
      guests: households[0].guests.filter((guest) => guest.id !== 4),
    },
  ],
  canonical: [
    {
      ...households[0],
      guests: [
        ...households[0].guests,
        {
          id: 4,
          firstName: 'Taylor',
          lastName: 'Rivera',
          email: null,
          phone: null,
          householdId: 'household-1',
          weddingId: 'wedding-1',
          isPrimaryContact: false,
          ageGroup: 'ADULT',
          guestTags: [],
          createdAt: new Date('2026-01-03T00:00:00.000Z'),
          updatedAt: new Date('2026-01-03T00:00:00.000Z'),
          invitations: [
            {
              id: 'inv-5',
              weddingId: 'wedding-1',
              guestId: 4,
              eventId: 'event-2',
              rsvp: 'Attending',
              dietaryRestrictions: null,
              submittedBy: null,
              submittedAt: null,
              invitedAt: new Date('2026-01-03T00:00:00.000Z'),
              createdAt: new Date('2026-01-03T00:00:00.000Z'),
              updatedAt: new Date('2026-01-03T00:00:00.000Z'),
            },
          ],
        },
      ],
    },
  ],
}

const _TAG_FAMILY_ID = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890'

const _householdsWithCountries: HouseholdWithGuests[] = [
  { ...households[0], country: 'US' },
  {
    ...householdsWithSecondFamily[1],
    country: 'UK',
  },
]

// The contact editor shows one email/phone pair per household member; the first is guest 1.
const getEmailInput = (index = 0) =>
  screen.getAllByRole('textbox', { name: 'Email' })[index] as HTMLElement
const queryEmailInputs = () => screen.queryAllByRole('textbox', { name: 'Email' })

describe('GuestsView', () => {
  beforeEach(() => {
    mockToggleGuestForm.mockReset()
    mockRefresh.mockReset()
    mockHouseholdUpdateMutate.mockReset()
    mockBulkDeleteMutate.mockReset()
    mockBulkEmailMutate.mockReset()
    mockBulkSetSideMutate.mockReset()
    mockDashboardInvalidate.mockReset()
    shouldMutationFail = false
    mutationError = undefined
    deferMutationResolution = false
    pendingMutationSuccess = undefined
    mockTagsData = []
    jest.mocked(toast.error).mockClear()
  })

  it('should save canonical household guest party when members modal is saved from a filtered list', async () => {
    render(
      <GuestsView
        events={events}
        households={householdsWithFilteredGuests.displayed}
        allHouseholds={householdsWithFilteredGuests.canonical}
        selectedEventId='event-1'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Manage members' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save members' }))

    await waitFor(() => {
      expect(mockHouseholdUpdateMutate).toHaveBeenCalled()
    })

    const payload = mockHouseholdUpdateMutate.mock.calls[0]?.[0] as {
      guestParty: Array<{ guestId: number }>
    }
    expect(payload.guestParty).toHaveLength(3)
    expect(payload.guestParty.map((guest) => guest.guestId)).toEqual([1, 2, 4])
  })

  it('should patch the saved household even if selection changes before mutation resolves', async () => {
    deferMutationResolution = true

    render(
      <GuestsView
        events={events}
        households={householdsWithSecondFamily}
        selectedEventId='all'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit Contact & Address' }))
    fireEvent.change(getEmailInput(), {
      target: { value: 'late-success@example.com' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    fireEvent.click(screen.getByRole('button', { name: 'Close guest details' }))
    fireEvent.click(screen.getByRole('button', { name: 'Discard and close' }))
    fireEvent.click(screen.getByRole('button', { name: /select brooke chen household/i }))

    await act(async () => {
      pendingMutationSuccess?.()
    })

    await waitFor(() => {
      expect(mockDashboardInvalidate).toHaveBeenCalled()
    })

    expect(screen.getByText('brooke@example.com')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close guest details' }))
    fireEvent.click(screen.getByRole('button', { name: 'Discard and close' }))
    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
    expect(screen.getByText('late-success@example.com')).toBeInTheDocument()
  }, 10000)

  it('should keep search/filter and add guest while rendering slim cards', () => {
    render(
      <GuestsView
        events={events}
        households={households}
        selectedEventId='all'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    expect(screen.getByPlaceholderText('Find guests')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'RSVP Status' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Guest Tag' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Country' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Households' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Person Audit' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sort by Name' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sort by Party Size' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Card view' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Table view' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add Guest' })).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /select alex rivera household/i })
    ).toBeInTheDocument()
  })

  it('should switch to person audit mode and show table headings', () => {
    render(
      <GuestsView
        events={events}
        households={householdsWithSecondFamily}
        selectedEventId='all'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Person Audit' }))

    expect(screen.getByRole('columnheader', { name: 'Person' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Household' })).toBeInTheDocument()
  })

  it('should show and clear active search state via the Clear control', () => {
    render(
      <GuestsView
        events={events}
        households={householdsWithSecondFamily}
        selectedEventId='all'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument()

    fireEvent.change(screen.getByPlaceholderText('Find guests'), { target: { value: 'Brooke' } })

    expect(screen.getByRole('button', { name: 'Clear' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))

    expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /select alex rivera household/i })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /select brooke chen household/i })
    ).toBeInTheDocument()
  })

  it('wires Add Guest and Import Guests toolbar buttons with non-submit button semantics', () => {
    const onImportClick = jest.fn()
    const setPrefillHousehold = jest.fn()
    mockToggleGuestForm.mockClear()

    render(
      <GuestsView
        events={events}
        households={households}
        selectedEventId='all'
        setPrefillHousehold={setPrefillHousehold}
        setPrefillEvent={jest.fn()}
        onImportClick={onImportClick}
      />
    )

    const importButton = screen.getByRole('button', { name: 'Import Guests' })
    const addButton = screen.getByRole('button', { name: 'Add Guest' })

    fireEvent.click(importButton)
    fireEvent.click(addButton)

    expect(importButton).toHaveAttribute('type', 'button')
    expect(addButton).toHaveAttribute('type', 'button')
    expect(onImportClick).toHaveBeenCalledTimes(1)
    expect(setPrefillHousehold).toHaveBeenCalledWith(undefined)
    expect(mockToggleGuestForm).toHaveBeenCalledTimes(1)
  })

  it('should show an empty async status when no households match', () => {
    render(
      <GuestsView
        events={events}
        households={[]}
        selectedEventId='all'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    expect(screen.getByRole('status')).toHaveTextContent('No households yet')
  })

  it('should open drawer with section-level edit controls and no full-editor action', () => {
    render(
      <GuestsView
        events={events}
        households={households}
        selectedEventId='event-1'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))

    expect(screen.getByText('alex@example.com')).toBeInTheDocument()
    expect(queryEmailInputs()).toHaveLength(0)
    expect(screen.getByRole('button', { name: 'Edit Contact & Address' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit Notes' })).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Continue in Full Editor' })
    ).not.toBeInTheDocument()
  })

  it('should render inline tag input for each member in the modal', () => {
    render(
      <GuestsView
        events={events}
        households={households}
        selectedEventId='event-1'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Manage members' }))

    expect(screen.getByTestId('Tags for Alex Rivera')).toBeInTheDocument()
  })

  it('should open Manage Household Members modal from Party Members section', () => {
    render(
      <GuestsView
        events={events}
        households={households}
        selectedEventId='event-1'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Manage members' }))

    expect(screen.getByRole('dialog', { name: 'Manage Household Members' })).toBeInTheDocument()
  })

  it('should keeps drawer draft intact when members modal is saved', async () => {
    render(
      <GuestsView
        events={events}
        households={households}
        selectedEventId='event-1'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit Contact & Address' }))
    fireEvent.change(getEmailInput(), {
      target: { value: 'draft-only@example.com' },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Manage members' }))
    fireEvent.click(screen.getByRole('button', { name: /add guest/i }))
    fireEvent.change(screen.getByLabelText('First name (member 3)'), {
      target: { value: 'Taylor' },
    })
    fireEvent.change(screen.getByLabelText('Last name (member 3)'), {
      target: { value: 'Rivera' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save members' }))

    await waitFor(() => {
      expect(mockHouseholdUpdateMutate).toHaveBeenCalled()
    })

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Save changes' })).toBeInTheDocument()
    })

    expect(screen.getAllByText('Taylor Rivera').length).toBeGreaterThan(0)
    expect(getEmailInput()).toHaveValue('draft-only@example.com')
  }, 10000)

  it('should updates drawer party members after adding member in modal and saving', async () => {
    render(
      <GuestsView
        events={events}
        households={households}
        selectedEventId='event-1'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Manage members' }))

    fireEvent.click(screen.getByRole('button', { name: /add guest/i }))
    fireEvent.change(screen.getByLabelText('First name (member 3)'), {
      target: { value: 'Taylor' },
    })
    fireEvent.change(screen.getByLabelText('Last name (member 3)'), {
      target: { value: 'Rivera' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save members' }))

    await waitFor(() => {
      expect(screen.getAllByText('Taylor Rivera').length).toBeGreaterThan(0)
    })
  })

  it('should initialize newly added household members as not invited to every event', async () => {
    render(
      <GuestsView
        events={events}
        households={households}
        selectedEventId='event-1'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Manage members' }))

    fireEvent.click(screen.getByRole('button', { name: /add guest/i }))
    fireEvent.change(screen.getByLabelText('First name (member 3)'), {
      target: { value: 'Taylor' },
    })
    fireEvent.change(screen.getByLabelText('Last name (member 3)'), {
      target: { value: 'Rivera' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save members' }))

    await waitFor(() => {
      expect(mockHouseholdUpdateMutate).toHaveBeenCalled()
    })

    const payload = mockHouseholdUpdateMutate.mock.calls[0]?.[0] as {
      guestParty: Array<{ guestId?: number; firstName: string; lastName: string; invites: unknown }>
    }
    const newGuest = payload.guestParty.find(
      (guest) => guest.firstName === 'Taylor' && guest.lastName === 'Rivera'
    )

    expect(newGuest).toMatchObject({
      guestId: undefined,
      invites: {
        'event-1': 'Not Invited',
        'event-2': 'Not Invited',
      },
    })
  })

  it('should keep modal open and preserve draft values when member save fails', async () => {
    shouldMutationFail = true

    render(
      <GuestsView
        events={events}
        households={households}
        selectedEventId='event-1'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Manage members' }))

    fireEvent.click(screen.getByRole('button', { name: /add guest/i }))
    fireEvent.change(screen.getByLabelText('First name (member 3)'), {
      target: { value: 'Taylor' },
    })
    fireEvent.change(screen.getByLabelText('Last name (member 3)'), {
      target: { value: 'Rivera' },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Save members' }))

    await waitFor(() => {
      expect(mockHouseholdUpdateMutate).toHaveBeenCalled()
    })

    expect(screen.getByRole('dialog', { name: 'Manage Household Members' })).toBeInTheDocument()
    expect(screen.getByLabelText('First name (member 3)')).toHaveValue('Taylor')
    expect(screen.getByLabelText('Last name (member 3)')).toHaveValue('Rivera')
    await waitFor(() => {
      expect(screen.getByText('Unable to save members. Please try again.')).toBeInTheDocument()
    })
  })

  it('should block member save when required names are missing', () => {
    render(
      <GuestsView
        events={events}
        households={households}
        selectedEventId='event-1'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Manage members' }))
    fireEvent.click(screen.getByRole('button', { name: /add guest/i }))

    expect(
      screen.getByText('Each household member must include a first and last name.')
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Save members' }))

    expect(mockHouseholdUpdateMutate).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'Manage Household Members' })).toBeInTheDocument()
  })

  it('should show remove disabled for current primary until another member is primary', () => {
    render(
      <GuestsView
        events={events}
        households={households}
        selectedEventId='event-1'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Manage members' }))

    expect(screen.getByRole('button', { name: 'Remove Alex Rivera' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Set Jamie Rivera as primary' }))
    expect(screen.getByRole('button', { name: 'Remove Alex Rivera' })).toBeEnabled()
  })

  it('should show dirty actions and save updated values in drawer', async () => {
    render(
      <GuestsView
        events={events}
        households={households}
        selectedEventId='event-1'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit Contact & Address' }))

    const emailInput = getEmailInput()
    fireEvent.change(emailInput, { target: { value: 'updated@example.com' } })

    expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Discard changes' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => {
      expect(mockHouseholdUpdateMutate).toHaveBeenCalled()
      expect(mockDashboardInvalidate).toHaveBeenCalled()
    })

    expect(queryEmailInputs()).toHaveLength(0)
    expect(screen.getByText('updated@example.com')).toBeInTheDocument()
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument()
  })

  it("lets each member's own email and phone be edited and saved, leaving the others untouched", async () => {
    render(
      <GuestsView
        events={events}
        households={households}
        selectedEventId='event-1'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit Contact & Address' }))

    // One email and one phone field per household member.
    expect(queryEmailInputs()).toHaveLength(2)
    expect(document.querySelector('input[name="phone-1"]')).not.toBeNull()
    expect(document.querySelector('input[name="phone-2"]')).not.toBeNull()

    fireEvent.change(getEmailInput(1), { target: { value: 'jamie.new@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(mockHouseholdUpdateMutate).toHaveBeenCalled())
    const payload = mockHouseholdUpdateMutate.mock.calls[0]?.[0] as {
      guestParty: Array<{ guestId: number; email: string | null }>
    }
    expect(payload.guestParty.find((guest) => guest.guestId === 1)?.email).toBe('alex@example.com')
    expect(payload.guestParty.find((guest) => guest.guestId === 2)?.email).toBe(
      'jamie.new@example.com'
    )
    expect(screen.getByText('jamie.new@example.com')).toBeInTheDocument()
  })

  it("clears a member's email when the field is emptied", async () => {
    render(
      <GuestsView
        events={events}
        households={households}
        selectedEventId='event-1'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit Contact & Address' }))
    fireEvent.change(getEmailInput(0), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(mockHouseholdUpdateMutate).toHaveBeenCalled())
    const payload = mockHouseholdUpdateMutate.mock.calls[0]?.[0] as {
      guestParty: Array<{ guestId: number; email: string | null }>
    }
    expect(payload.guestParty.find((guest) => guest.guestId === 1)?.email).toBeNull()
  })

  it('tells the user when an email is already used by another guest', async () => {
    shouldMutationFail = true
    mutationError = {
      data: { code: 'CONFLICT' },
      message: 'Another guest already uses one of those email addresses.',
    }
    render(
      <GuestsView
        events={events}
        households={households}
        selectedEventId='event-1'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit Contact & Address' }))
    fireEvent.change(getEmailInput(1), { target: { value: 'taken@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Another guest already uses one of those email addresses.'
      )
    )
  })

  describe('bulk selection', () => {
    const renderTwoHouseholds = () =>
      render(
        <GuestsView
          events={events}
          households={householdsWithSecondFamily}
          selectedEventId='all'
          setPrefillHousehold={jest.fn()}
          setPrefillEvent={jest.fn()}
          onImportClick={jest.fn()}
        />
      )

    it('selects households without opening the details drawer, and shows the bulk bar', () => {
      renderTwoHouseholds()

      expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Select' }))
      fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
      fireEvent.click(screen.getByRole('button', { name: /select brooke/i }))

      expect(screen.getByRole('region', { name: 'Bulk actions' })).toHaveTextContent(
        '2 households selected'
      )
      expect(screen.queryByText('Unsaved changes')).toBeNull()
      expect(screen.queryByRole('button', { name: 'Edit Contact & Address' })).toBeNull()

      // Clicking again unselects.
      fireEvent.click(screen.getByRole('button', { name: /select brooke/i }))
      expect(screen.getByRole('region', { name: 'Bulk actions' })).toHaveTextContent(
        '1 household selected'
      )
    })

    it('selects all visible households and clears them again', () => {
      renderTwoHouseholds()

      fireEvent.click(screen.getByRole('button', { name: 'Select' }))
      fireEvent.click(screen.getByRole('button', { name: 'Select all 2' }))
      expect(screen.getByRole('region', { name: 'Bulk actions' })).toHaveTextContent(
        '2 households selected'
      )

      fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
      expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull()
    })

    it('deletes the selected households in one confirmed action and removes them from the list', async () => {
      renderTwoHouseholds()

      fireEvent.click(screen.getByRole('button', { name: 'Select' }))
      fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
      fireEvent.click(screen.getByRole('button', { name: /select brooke/i }))
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }))

      expect(screen.getByText('Delete 2 households?')).toBeInTheDocument()
      expect(mockBulkDeleteMutate).not.toHaveBeenCalled()

      fireEvent.click(screen.getByRole('button', { name: 'Delete 2 households' }))

      await waitFor(() =>
        expect(mockBulkDeleteMutate).toHaveBeenCalledWith({
          householdIds: ['household-1', 'household-2'],
        })
      )
      expect(mockDashboardInvalidate).toHaveBeenCalled()
      expect(mockRefresh).toHaveBeenCalled() // the page's server data is re-read
      await waitFor(() => {
        expect(screen.queryByRole('button', { name: /select alex rivera household/i })).toBeNull()
        expect(screen.queryByRole('button', { name: /select brooke/i })).toBeNull()
      })
      expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull()
    })

    it('does not delete anything when the confirmation is cancelled', () => {
      renderTwoHouseholds()

      fireEvent.click(screen.getByRole('button', { name: 'Select' }))
      fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

      expect(mockBulkDeleteMutate).not.toHaveBeenCalled()
      expect(screen.getByRole('region', { name: 'Bulk actions' })).toBeInTheDocument()
    })

    it('emails save the dates to just the selected households, counting those with no email', () => {
      const withoutBrookeEmail = householdsWithSecondFamily.map((household) =>
        household.id === 'household-2'
          ? { ...household, guests: household.guests.map((guest) => ({ ...guest, email: null })) }
          : household
      )
      render(
        <GuestsView
          events={events}
          households={withoutBrookeEmail}
          selectedEventId='all'
          setPrefillHousehold={jest.fn()}
          setPrefillEvent={jest.fn()}
          onImportClick={jest.fn()}
        />
      )

      fireEvent.click(screen.getByRole('button', { name: 'Select' }))
      fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
      fireEvent.click(screen.getByRole('button', { name: /select brooke/i }))
      fireEvent.click(screen.getByRole('button', { name: 'Email save the dates' }))

      // Alex's household has emails; Brooke's has none.
      expect(screen.getByText(/This emails 1 household of the 2 selected/)).toBeInTheDocument()
      expect(
        screen.getByText(/1 household will be skipped because no one in them has an email/)
      ).toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: 'Send to 1 household' }))
      expect(mockBulkEmailMutate).toHaveBeenCalledWith({
        householdIds: ['household-1', 'household-2'],
      })
    })

    it('leaves selection mode and clears the selection when "Done selecting" is pressed', () => {
      renderTwoHouseholds()

      fireEvent.click(screen.getByRole('button', { name: 'Select' }))
      fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
      fireEvent.click(screen.getByRole('button', { name: 'Done selecting' }))

      expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull()
      // Normal behaviour is back: clicking opens the drawer.
      fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
      expect(screen.getByRole('button', { name: 'Edit Contact & Address' })).toBeInTheDocument()
    })
  })

  describe('bride and groom side', () => {
    const withSides = (
      sides: Record<string, Array<'BRIDE' | 'GROOM' | null>>
    ): HouseholdWithGuests[] =>
      householdsWithSecondFamily.map((household) => ({
        ...household,
        guests: household.guests.map((guest, index) => ({
          ...guest,
          side: sides[household.id]?.[index] ?? null,
        })),
      }))

    const renderWithSides = (sides: Record<string, Array<'BRIDE' | 'GROOM' | null>>) =>
      render(
        <GuestsView
          events={events}
          households={withSides(sides)}
          selectedEventId='all'
          setPrefillHousehold={jest.fn()}
          setPrefillEvent={jest.fn()}
          onImportClick={jest.fn()}
        />
      )

    it("shows each household's side on its card, and Mixed when it spans both", () => {
      renderWithSides({ 'household-1': ['BRIDE', 'GROOM'], 'household-2': ['GROOM'] })

      expect(screen.getByText('Mixed sides')).toBeInTheDocument()
      // "Groom's" is on the filter toggle and on household 2's card.
      expect(screen.getAllByText("Groom's")).toHaveLength(2)
    })

    it('adds a Side column to the person table', () => {
      renderWithSides({ 'household-1': ['BRIDE', null], 'household-2': ['GROOM'] })

      fireEvent.click(screen.getByRole('button', { name: 'Table view' }))

      expect(screen.getByRole('columnheader', { name: 'Side' })).toBeInTheDocument()
      // Each label appears once on the filter toggle and once in the table.
      expect(screen.getAllByText("Bride's")).toHaveLength(2)
      expect(screen.getAllByText("Groom's")).toHaveLength(2)
    })

    it('filters the list to one side', () => {
      renderWithSides({ 'household-1': ['BRIDE', 'BRIDE'], 'household-2': ['GROOM'] })

      fireEvent.click(
        within(screen.getByRole('group', { name: 'Filter by side' })).getByRole('button', {
          name: "Groom's",
        })
      )

      expect(screen.queryByRole('button', { name: /select alex rivera household/i })).toBeNull()
      expect(screen.getByRole('button', { name: /select brooke/i })).toBeInTheDocument()

      fireEvent.click(
        within(screen.getByRole('group', { name: 'Filter by side' })).getByRole('button', {
          name: 'All sides',
        })
      )
      expect(
        screen.getByRole('button', { name: /select alex rivera household/i })
      ).toBeInTheDocument()
    })

    it('does not resend a side the user did not change when saving members', async () => {
      // The guest list may be showing a stale copy; an untouched member must not overwrite the
      // saved side, so it is left out of the update.
      const stale = households.map((household) => ({
        ...household,
        guests: household.guests.map((guest) => ({ ...guest, side: null })),
      }))
      render(
        <GuestsView
          events={events}
          households={stale}
          selectedEventId='event-1'
          setPrefillHousehold={jest.fn()}
          setPrefillEvent={jest.fn()}
          onImportClick={jest.fn()}
        />
      )

      fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
      fireEvent.click(screen.getByRole('button', { name: 'Manage members' }))
      fireEvent.click(screen.getByRole('button', { name: 'Save members' }))

      await waitFor(() => expect(mockHouseholdUpdateMutate).toHaveBeenCalled())
      const payload = mockHouseholdUpdateMutate.mock.calls[0]?.[0] as {
        guestParty: Array<{ side?: string | null }>
      }
      expect(payload.guestParty.length).toBeGreaterThan(0)
      for (const guest of payload.guestParty) {
        expect(guest.side).toBeUndefined()
      }
    })

    it('sets the side for the selected households from the bulk bar', async () => {
      renderWithSides({})

      fireEvent.click(screen.getByRole('button', { name: 'Select' }))
      fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
      fireEvent.click(screen.getByRole('button', { name: /select brooke/i }))

      fireEvent.keyDown(screen.getByRole('button', { name: 'Set side' }), { key: 'Enter' })
      fireEvent.click(await screen.findByRole('menuitem', { name: "Bride's guests" }))

      expect(mockBulkSetSideMutate).toHaveBeenCalledWith({
        householdIds: ['household-1', 'household-2'],
        side: 'BRIDE',
      })
      expect(mockRefresh).toHaveBeenCalled() // the page's server data is re-read
      // The cards reflect the change straight away.
      await waitFor(() => expect(screen.getAllByText("Bride's").length).toBeGreaterThan(0))
    })
  })

  it('should discard dirty changes and restore baseline values', () => {
    render(
      <GuestsView
        events={events}
        households={households}
        selectedEventId='event-1'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit Notes' }))

    fireEvent.change(screen.getByPlaceholderText('No notes yet'), {
      target: { value: 'Bring high chair' },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }))

    expect(queryEmailInputs()).toHaveLength(0)
    expect(screen.getByText('Vegetarian meals only')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument()
  })

  it('should preserve dirty draft when save fails', () => {
    shouldMutationFail = true

    render(
      <GuestsView
        events={events}
        households={households}
        selectedEventId='event-1'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit Contact & Address' }))
    fireEvent.change(getEmailInput(), {
      target: { value: 'failed-save@example.com' },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    expect(getEmailInput()).toHaveValue('failed-save@example.com')
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeInTheDocument()
  })

  it('clears invalid legacy phone values from the contact editor and save payload', async () => {
    const householdsWithLegacyPhones: HouseholdWithGuests[] = [
      {
        ...households[0],
        guests: households[0].guests.map((guest) => ({
          ...guest,
          phone: guest.isPrimaryContact ? '+1-555-0101' : '+1-555-0102',
        })),
      },
    ]

    render(
      <GuestsView
        events={events}
        households={householdsWithLegacyPhones}
        selectedEventId='event-1'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit Contact & Address' }))

    expect(document.querySelector('input[name="phone-1"]')).toHaveValue('')

    fireEvent.change(getEmailInput(), {
      target: { value: 'legacy-fixed@example.com' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => {
      expect(mockHouseholdUpdateMutate).toHaveBeenCalled()
    })

    const payload = mockHouseholdUpdateMutate.mock.calls[0]?.[0] as {
      guestParty: Array<{ guestId: number; phone: string | null }>
    }

    expect(payload.guestParty).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ guestId: 1, phone: null }),
        expect.objectContaining({ guestId: 2, phone: null }),
      ])
    )
  })

  it('should guard closing when there are unsaved changes', () => {
    render(
      <GuestsView
        events={events}
        households={households}
        selectedEventId='event-1'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit Notes' }))
    fireEvent.change(screen.getByPlaceholderText('No notes yet'), {
      target: { value: 'Unsaved text' },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Close guest details' }))

    expect(screen.getByText('Discard unsaved changes?')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Keep editing' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Discard and close' })).toBeInTheDocument()
  })

  it('should include a link to manage RSVPs in events page', () => {
    render(
      <GuestsView
        events={events}
        households={households}
        selectedEventId='event-1'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))

    const manageLink = screen.getByRole('link', { name: 'Manage in Events' })
    expect(manageLink).toHaveAttribute('href', '/events?eventId=event-1&tab=rsvps')
  })

  it('should reset drawer values when drawer is discarded and closed', () => {
    render(
      <GuestsView
        events={events}
        households={households}
        selectedEventId='event-1'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit Contact & Address' }))
    fireEvent.change(getEmailInput(), {
      target: { value: 'temp@example.com' },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Close guest details' }))
    fireEvent.click(screen.getByRole('button', { name: 'Discard and close' }))

    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
    expect(queryEmailInputs()).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Edit Contact & Address' }))
    expect(getEmailInput()).toHaveValue('alex@example.com')
  })

  it('should open another household in display mode with fresh values after closing edit', () => {
    render(
      <GuestsView
        events={events}
        households={householdsWithSecondFamily}
        selectedEventId='all'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit Contact & Address' }))
    fireEvent.change(getEmailInput(), {
      target: { value: 'temp@example.com' },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Close guest details' }))
    fireEvent.click(screen.getByRole('button', { name: 'Discard and close' }))
    fireEvent.click(screen.getByRole('button', { name: /select brooke chen household/i }))

    expect(queryEmailInputs()).toHaveLength(0)
    expect(screen.getByText('brooke@example.com')).toBeInTheDocument()
  })

  it('should show mixed RSVP state in all-events mode for guests with mixed responses', () => {
    const householdsWithMixedRsvp: HouseholdWithGuests[] = [
      {
        ...households[0],
        guests: [
          {
            ...households[0].guests[0],
            invitations: [
              {
                ...households[0].guests[0].invitations[0],
                rsvp: 'Attending',
              },
              {
                ...households[0].guests[0].invitations[1],
                rsvp: 'Declined',
              },
            ],
          },
        ],
      },
    ]

    render(
      <GuestsView
        events={events}
        households={householdsWithMixedRsvp}
        selectedEventId='all'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))

    expect(screen.getByText('Mixed')).toBeInTheDocument()
  })

  it('should show known and missing household details in drawer', () => {
    render(
      <GuestsView
        events={events}
        households={households}
        selectedEventId='event-1'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))

    expect(screen.getByText('Contact & Address')).toBeInTheDocument()
    expect(screen.getByText('alex@example.com')).toBeInTheDocument()
    expect(screen.getByText('+12025550111')).toBeInTheDocument()
    expect(screen.getByText('123 Main St, Austin, TX, 73301, US')).toBeInTheDocument()
  })

  it('should render an accessible event edit button in selected event header', () => {
    const setPrefillEvent = jest.fn()

    render(
      <GuestsView
        events={events}
        households={households}
        selectedEventId='event-1'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={setPrefillEvent}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Edit event details' }))

    expect(setPrefillEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventId: 'event-1',
        eventName: 'Wedding Day',
      })
    )
  })

  it('should filter households by first name', () => {
    render(
      <GuestsView
        events={events}
        households={householdsWithSecondFamily}
        selectedEventId='all'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.change(screen.getByPlaceholderText('Find guests'), { target: { value: 'Brooke' } })

    expect(
      screen.queryByRole('button', { name: /select alex rivera household/i })
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /select brooke chen household/i })
    ).toBeInTheDocument()
  })

  it('should filter households by last name', () => {
    render(
      <GuestsView
        events={events}
        households={householdsWithSecondFamily}
        selectedEventId='all'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.change(screen.getByPlaceholderText('Find guests'), { target: { value: 'Chen' } })

    expect(
      screen.queryByRole('button', { name: /select alex rivera household/i })
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /select brooke chen household/i })
    ).toBeInTheDocument()
  })

  it('should filter households by full name', () => {
    render(
      <GuestsView
        events={events}
        households={householdsWithSecondFamily}
        selectedEventId='all'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.change(screen.getByPlaceholderText('Find guests'), {
      target: { value: 'Alex Rivera' },
    })

    expect(
      screen.getByRole('button', { name: /select alex rivera household/i })
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /select brooke chen household/i })
    ).not.toBeInTheDocument()
  })

  it('should filter guests case-insensitively', () => {
    render(
      <GuestsView
        events={events}
        households={householdsWithSecondFamily}
        selectedEventId='all'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.change(screen.getByPlaceholderText('Find guests'), { target: { value: 'alex' } })

    expect(
      screen.getByRole('button', { name: /select alex rivera household/i })
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /select brooke chen household/i })
    ).not.toBeInTheDocument()
  })

  it('should sort households by name and reset to default order', () => {
    render(
      <GuestsView
        events={events}
        households={householdsWithSecondFamily}
        selectedEventId='all'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    const householdButtons = () =>
      screen
        .getAllByRole('button', { name: /select .* household/i })
        .map((node) => node.textContent)

    expect(householdButtons()[0]).toContain('Alex Rivera')

    fireEvent.click(screen.getByRole('button', { name: 'Sort by Name' }))
    expect(householdButtons()[0]).toContain('Alex Rivera')

    fireEvent.click(screen.getByRole('button', { name: 'Sort by Name' }))
    expect(householdButtons()[0]).toContain('Brooke Chen')

    fireEvent.click(screen.getByRole('button', { name: 'Sort by Name' }))
    expect(householdButtons()[0]).toContain('Alex Rivera')
  })

  it('should display attendance likelihood section in the drawer', () => {
    render(
      <GuestsView
        events={events}
        households={households}
        selectedEventId='all'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))

    expect(screen.getByText('Attendance Likelihood')).toBeInTheDocument()
    expect(screen.getByText('Drag slider to set likelihood')).toBeInTheDocument()
  })

  it('should include likelihoodOfAttending in save payload when slider is changed', async () => {
    render(
      <GuestsView
        events={events}
        households={households}
        selectedEventId='all'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))

    // Change the slider value — the Radix Slider renders a hidden input
    const slider = screen.getByRole('slider')
    // Simulate changing the slider by setting aria-valuenow via keyboard
    fireEvent.keyDown(slider, { key: 'ArrowRight' })

    // Drawer should now show save/discard buttons (dirty state)
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => {
      expect(mockHouseholdUpdateMutate).toHaveBeenCalled()
    })

    const payload = mockHouseholdUpdateMutate.mock.calls[0]?.[0] as {
      likelihoodOfAttending: number | null
    }
    expect(payload.likelihoodOfAttending).toEqual(expect.any(Number))
  })

  it('should initialize slider with household likelihoodOfAttending value', () => {
    const householdsWithLikelihood: HouseholdWithGuests[] = [
      { ...households[0], likelihoodOfAttending: 4 },
    ]

    render(
      <GuestsView
        events={events}
        households={householdsWithLikelihood}
        selectedEventId='all'
        setPrefillHousehold={jest.fn()}
        setPrefillEvent={jest.fn()}
        onImportClick={jest.fn()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /select alex rivera household/i }))

    const slider = screen.getByRole('slider')
    expect(slider).toHaveAttribute('aria-valuenow', '4')
    // "Drag slider to set likelihood" should NOT be shown when value is set
    expect(screen.queryByText('Drag slider to set likelihood')).not.toBeInTheDocument()
  })
})
