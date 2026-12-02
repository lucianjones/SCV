jest.mock('~/lib/auth-permissions', () => require('~/lib/__mocks__/auth-permissions'))

import type { HouseholdInviteService } from '~/server/application/household-invite/household-invite.service'
import {
  chooseHouseholdEmail,
  SaveTheDateEmailService,
} from '~/server/application/household-invite/save-the-date-email.service'

const authz = {
  userId: 'user-123',
  activeOrganization: { organizationId: 'org-123', role: 'owner' },
}

type GuestRow = { email: string | null; isPrimaryContact: boolean }

const household = (id: string, guests: GuestRow[]) => ({ id, guests })

const createService = (
  households: ReturnType<typeof household>[],
  options: { templateId?: string | undefined; configured?: boolean; events?: unknown[] } = {}
) => {
  const db = {
    event: {
      findMany: jest
        .fn()
        .mockResolvedValue(options.events ?? [{ id: 'event-ceremony', name: 'Ceremony' }]),
    },
    household: {
      findMany: jest.fn().mockResolvedValue(households),
      findFirst: jest.fn().mockResolvedValue(households[0] ?? null),
    },
  }
  const inviteService = {
    ensureInviteLinks: jest.fn(async (_weddingId: string, ids: string[]) => {
      return new Map(ids.map((id) => [id, `https://example.com/w/site/save-the-date/${id}`]))
    }),
  }
  const sendBatch = jest.fn().mockResolvedValue({ sent: 0, failures: [] })
  sendBatch.mockImplementation(async (_templateId: string, emails: unknown[]) => ({
    sent: emails.length,
    failures: [],
  }))
  const service = new SaveTheDateEmailService(
    db as never,
    inviteService as unknown as HouseholdInviteService,
    {
      getTemplateId: () => ('templateId' in options ? options.templateId : 'tmpl_std'),
      isEmailConfigured: () => options.configured ?? true,
      sendBatch,
    }
  )
  return { service, db, inviteService, sendBatch }
}

describe('SaveTheDateEmailService', () => {
  it('only considers households with a guest invited to the ceremony', async () => {
    const { service, db } = createService([])

    await service.preview(authz as never, 'wedding-1')

    expect(db.household.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          weddingId: 'wedding-1',
          guests: {
            some: {
              invitations: { some: { eventId: 'event-ceremony', rsvp: { not: 'Not Invited' } } },
            },
          },
        },
      })
    )
  })

  it('emails the primary contact, falls back to the first guest with an email, and skips households without one', async () => {
    const { service, sendBatch, inviteService } = createService([
      household('h-primary', [
        { email: 'first@example.com', isPrimaryContact: false },
        { email: ' primary@example.com ', isPrimaryContact: true },
      ]),
      household('h-fallback', [
        { email: null, isPrimaryContact: true },
        { email: 'second@example.com', isPrimaryContact: false },
      ]),
      household('h-none', [
        { email: null, isPrimaryContact: true },
        { email: '  ', isPrimaryContact: false },
      ]),
    ])

    const result = await service.send(authz as never, 'wedding-1', {
      baseUrl: 'https://example.com',
    })

    expect(result).toEqual({ sent: 2, failed: 0, skippedNoEmail: 1, errors: [] })
    expect(inviteService.ensureInviteLinks).toHaveBeenCalledWith(
      'wedding-1',
      ['h-primary', 'h-fallback'],
      'https://example.com'
    )
    expect(sendBatch).toHaveBeenCalledWith(
      'tmpl_std',
      [
        {
          to: 'primary@example.com',
          variables: { SAVE_THE_DATE_URL: 'https://example.com/w/site/save-the-date/h-primary' },
        },
        {
          to: 'second@example.com',
          variables: { SAVE_THE_DATE_URL: 'https://example.com/w/site/save-the-date/h-fallback' },
        },
      ],
      expect.stringMatching(/^std-[0-9a-f]{64}$/)
    )
  })

  it('uses the same idempotency key for identical sends so double clicks do not email twice', async () => {
    const households = [household('h-1', [{ email: 'a@example.com', isPrimaryContact: true }])]
    const first = createService(households)
    const second = createService(households)

    await first.service.send(authz as never, 'wedding-1', { baseUrl: 'https://example.com' })
    await second.service.send(authz as never, 'wedding-1', { baseUrl: 'https://example.com' })

    expect(first.sendBatch.mock.calls[0]?.[2]).toBe(second.sendBatch.mock.calls[0]?.[2])
  })

  it('reports failures with distinct messages', async () => {
    const { service, sendBatch } = createService([
      household('h-1', [{ email: 'a@example.com', isPrimaryContact: true }]),
      household('h-2', [{ email: 'b@example.com', isPrimaryContact: true }]),
    ])
    sendBatch.mockResolvedValue({
      sent: 1,
      failures: [{ index: 1, message: 'Invalid `to` field' }],
    })

    await expect(
      service.send(authz as never, 'wedding-1', { baseUrl: 'https://example.com' })
    ).resolves.toEqual({ sent: 1, failed: 1, skippedNoEmail: 0, errors: ['Invalid `to` field'] })
  })

  it('refuses to send when the Resend template is not configured', async () => {
    const { service, sendBatch } = createService([], { templateId: undefined })

    await expect(
      service.send(authz as never, 'wedding-1', { baseUrl: 'https://example.com' })
    ).rejects.toHaveProperty('code', 'PRECONDITION_FAILED')
    expect(sendBatch).not.toHaveBeenCalled()
  })

  it('refuses to send when there is no Ceremony event', async () => {
    const { service } = createService([], { events: [] })

    await expect(service.preview(authz as never, 'wedding-1')).rejects.toHaveProperty(
      'code',
      'PRECONDITION_FAILED'
    )
  })

  it('falls back to the Wedding Day event when there is no Ceremony event', async () => {
    const { service, db } = createService([], {
      events: [{ id: 'event-wd', name: 'Wedding Day' }],
    })

    const preview = await service.preview(authz as never, 'wedding-1')

    expect(preview.ceremonyEventName).toBe('Wedding Day')
    expect(db.household.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          guests: {
            some: {
              invitations: { some: { eventId: 'event-wd', rsvp: { not: 'Not Invited' } } },
            },
          },
        }),
      })
    )
  })

  it('recognises ceremony events with a longer name, preferring exact matches', async () => {
    const { service, db } = createService([], {
      events: [
        { id: 'event-dinner', name: 'Rehearsal Dinner' },
        { id: 'event-garden', name: 'Garden Ceremony' },
      ],
    })

    const preview = await service.preview(authz as never, 'wedding-1')

    expect(preview.ceremonyEventName).toBe('Garden Ceremony')
    expect(db.household.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          guests: {
            some: {
              invitations: { some: { eventId: 'event-garden', rsvp: { not: 'Not Invited' } } },
            },
          },
        }),
      })
    )
  })

  it('sends nothing when no household qualifies', async () => {
    const { service, sendBatch } = createService([])

    await expect(
      service.send(authz as never, 'wedding-1', { baseUrl: 'https://example.com' })
    ).resolves.toEqual({ sent: 0, failed: 0, skippedNoEmail: 0, errors: [] })
    expect(sendBatch).not.toHaveBeenCalled()
  })

  describe('sendToHousehold', () => {
    const input = { householdId: 'h-1', baseUrl: 'https://example.com' }

    it('emails the household its own link, even outside the ceremony list, and returns the address', async () => {
      const { service, sendBatch, db, inviteService } = createService([
        household('h-1', [
          { email: 'first@example.com', isPrimaryContact: false },
          { email: 'primary@example.com', isPrimaryContact: true },
        ]),
      ])

      await expect(service.sendToHousehold(authz as never, 'wedding-1', input)).resolves.toEqual({
        email: 'primary@example.com',
      })

      expect(db.household.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'h-1', weddingId: 'wedding-1' } })
      )
      expect(inviteService.ensureInviteLinks).toHaveBeenCalledWith(
        'wedding-1',
        ['h-1'],
        'https://example.com'
      )
      expect(sendBatch).toHaveBeenCalledWith(
        'tmpl_std',
        [
          {
            to: 'primary@example.com',
            variables: { SAVE_THE_DATE_URL: 'https://example.com/w/site/save-the-date/h-1' },
          },
        ],
        expect.stringMatching(/^std-one-[0-9a-f]{64}$/)
      )
    })

    it('rejects a household where nobody has an email address', async () => {
      const { service, sendBatch } = createService([
        household('h-1', [{ email: null, isPrimaryContact: true }]),
      ])

      await expect(
        service.sendToHousehold(authz as never, 'wedding-1', input)
      ).rejects.toHaveProperty('code', 'BAD_REQUEST')
      expect(sendBatch).not.toHaveBeenCalled()
    })

    it('rejects a household outside the wedding', async () => {
      const { service, db, sendBatch } = createService([])
      db.household.findFirst.mockResolvedValue(null)

      await expect(
        service.sendToHousehold(authz as never, 'wedding-1', input)
      ).rejects.toHaveProperty('code', 'NOT_FOUND')
      expect(sendBatch).not.toHaveBeenCalled()
    })

    it('refuses when the template is not configured', async () => {
      const { service, sendBatch } = createService(
        [household('h-1', [{ email: 'a@example.com', isPrimaryContact: true }])],
        { templateId: undefined }
      )

      await expect(
        service.sendToHousehold(authz as never, 'wedding-1', input)
      ).rejects.toHaveProperty('code', 'PRECONDITION_FAILED')
      expect(sendBatch).not.toHaveBeenCalled()
    })

    it('surfaces a send failure instead of reporting success', async () => {
      const { service, sendBatch } = createService([
        household('h-1', [{ email: 'a@example.com', isPrimaryContact: true }]),
      ])
      sendBatch.mockResolvedValue({
        sent: 0,
        failures: [{ index: 0, message: 'Domain not verified' }],
      })

      await expect(service.sendToHousehold(authz as never, 'wedding-1', input)).rejects.toThrow(
        'Domain not verified'
      )
    })

    it('allows deliberate re-sends but de-duplicates an identical request in the same minute', async () => {
      jest.useFakeTimers().setSystemTime(new Date('2026-06-18T12:00:10.000Z'))
      const households = [household('h-1', [{ email: 'a@example.com', isPrimaryContact: true }])]
      const { service, sendBatch } = createService(households)

      await service.sendToHousehold(authz as never, 'wedding-1', input)
      jest.setSystemTime(new Date('2026-06-18T12:00:40.000Z'))
      await service.sendToHousehold(authz as never, 'wedding-1', input)
      jest.setSystemTime(new Date('2026-06-18T12:01:05.000Z'))
      await service.sendToHousehold(authz as never, 'wedding-1', input)
      jest.useRealTimers()

      const keys = sendBatch.mock.calls.map((call) => call[2])
      expect(keys[0]).toBe(keys[1])
      expect(keys[2]).not.toBe(keys[0])
    })
  })
})

describe('sendToHouseholds', () => {
  const input = { householdIds: ['h-1', 'h-2', 'h-3'], baseUrl: 'https://example.com' }

  it('emails only the chosen households, without requiring a ceremony invitation', async () => {
    const { service, db, sendBatch, inviteService } = createService(
      [
        household('h-1', [{ email: 'one@example.com', isPrimaryContact: true }]),
        household('h-2', [{ email: null, isPrimaryContact: true }]),
        household('h-3', [
          { email: null, isPrimaryContact: true },
          { email: 'three@example.com', isPrimaryContact: false },
        ]),
      ],
      { events: [] } // no Ceremony event at all: a selection must still work
    )

    const result = await service.sendToHouseholds(authz as never, 'wedding-1', input)

    expect(result).toEqual({ sent: 2, failed: 0, skippedNoEmail: 1, errors: [] })
    expect(db.household.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ['h-1', 'h-2', 'h-3'] }, weddingId: 'wedding-1' },
      })
    )
    expect(db.event.findMany).not.toHaveBeenCalled()
    expect(inviteService.ensureInviteLinks).toHaveBeenCalledWith(
      'wedding-1',
      ['h-1', 'h-3'],
      'https://example.com'
    )
    expect(sendBatch).toHaveBeenCalledWith(
      'tmpl_std',
      [
        {
          to: 'one@example.com',
          variables: { SAVE_THE_DATE_URL: 'https://example.com/w/site/save-the-date/h-1' },
        },
        {
          to: 'three@example.com',
          variables: { SAVE_THE_DATE_URL: 'https://example.com/w/site/save-the-date/h-3' },
        },
      ],
      expect.stringMatching(/^std-[0-9a-f]{64}$/)
    )
  })

  it('sends nothing when none of the chosen households has an email', async () => {
    const { service, sendBatch } = createService([
      household('h-1', [{ email: null, isPrimaryContact: true }]),
    ])

    await expect(
      service.sendToHouseholds(authz as never, 'wedding-1', { ...input, householdIds: ['h-1'] })
    ).resolves.toEqual({ sent: 0, failed: 0, skippedNoEmail: 1, errors: [] })
    expect(sendBatch).not.toHaveBeenCalled()
  })

  it('refuses when the template is not configured', async () => {
    const { service, sendBatch } = createService([], { templateId: undefined })

    await expect(
      service.sendToHouseholds(authz as never, 'wedding-1', input)
    ).rejects.toHaveProperty('code', 'PRECONDITION_FAILED')
    expect(sendBatch).not.toHaveBeenCalled()
  })
})

describe('chooseHouseholdEmail', () => {
  it('prefers the primary contact, falls back to the first guest with an email, else null', () => {
    expect(
      chooseHouseholdEmail([
        { email: 'a@example.com', isPrimaryContact: false },
        { email: ' b@example.com ', isPrimaryContact: true },
      ])
    ).toBe('b@example.com')
    expect(
      chooseHouseholdEmail([
        { email: null, isPrimaryContact: true },
        { email: 'c@example.com', isPrimaryContact: false },
      ])
    ).toBe('c@example.com')
    expect(chooseHouseholdEmail([{ email: '  ', isPrimaryContact: true }])).toBeNull()
  })
})
