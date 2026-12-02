'use client'

import { Mail, Trash2, Users, X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '~/components/ui/alert-dialog'
import { Button } from '~/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu'
import { GUEST_SIDE_OPTIONS, type GuestSide, guestSideLabel } from '~/lib/constants/guest'
import { chooseHouseholdEmail } from '~/lib/households/household-email'
import type { HouseholdWithGuests } from '~/server/application/dashboard/dashboard.types'
import { api } from '~/trpc/react'

const plural = (count: number, singular: string, pluralForm: string) =>
  `${count} ${count === 1 ? singular : pluralForm}`

type BulkActionBarProps = {
  /** The selected households that are currently visible in the list. */
  households: HouseholdWithGuests[]
  onClearSelection: () => void
  /** Called after households were deleted, with their ids, so the list can drop them. */
  onDeleted: (householdIds: string[]) => void
  /** Called after a side was set (or cleared with null) so the list can show it straight away. */
  onSideChanged: (householdIds: string[], side: GuestSide | null) => void
}

/**
 * Floating bar shown while households are selected on the guest list. Offers actions that apply to
 * the whole selection: emailing save the dates and deleting. Both ask for confirmation first and
 * only ever touch the households that are selected and visible.
 */
export function BulkActionBar({
  households,
  onClearSelection,
  onDeleted,
  onSideChanged,
}: Readonly<BulkActionBarProps>) {
  const [dialog, setDialog] = useState<'email' | 'delete' | null>(null)
  const utils = api.useUtils()
  // The guest list gets its data from the server page, so refresh it after a bulk change.
  const router = useRouter()

  const bulkDelete = api.household.bulkDelete.useMutation()
  const bulkSetSide = api.household.bulkSetSide.useMutation()
  const emailSelected = api.householdInvite.sendSaveTheDateEmailsToHouseholds.useMutation()

  const householdIds = useMemo(() => households.map((household) => household.id), [households])
  const guestCount = useMemo(
    () => households.reduce((count, household) => count + household.guests.length, 0),
    [households]
  )
  const withEmailCount = useMemo(
    () => households.filter((household) => chooseHouseholdEmail(household.guests)).length,
    [households]
  )
  const withoutEmailCount = households.length - withEmailCount

  if (households.length === 0) return null

  const busy = bulkDelete.isPending || emailSelected.isPending || bulkSetSide.isPending

  const closeDialog = (open: boolean) => {
    if (!open && busy) return
    if (!open) {
      setDialog(null)
      emailSelected.reset()
      bulkDelete.reset()
    }
  }

  const confirmDelete = () => {
    bulkDelete.mutate(
      { householdIds },
      {
        onSuccess: ({ deleted }) => {
          toast.success(`Deleted ${plural(deleted, 'household', 'households')}`)
          setDialog(null)
          onDeleted(householdIds)
          void utils.dashboard.getForActiveWorkspace.invalidate()
          router.refresh()
        },
        onError: (error) => {
          toast.error(error.message || 'Failed to delete the selected households')
        },
      }
    )
  }

  const emailResult = emailSelected.data

  const setSide = (side: GuestSide | null) => {
    bulkSetSide.mutate(
      { householdIds, side },
      {
        onSuccess: ({ updatedGuests }) => {
          toast.success(
            side
              ? `Marked ${plural(updatedGuests, 'guest', 'guests')} as ${guestSideLabel(side)} guests`
              : `Cleared the side for ${plural(updatedGuests, 'guest', 'guests')}`
          )
          onSideChanged(householdIds, side)
          void utils.dashboard.getForActiveWorkspace.invalidate()
          router.refresh()
        },
        onError: (error) => {
          toast.error(error.message || 'Failed to set the side')
        },
      }
    )
  }

  return (
    <>
      <div
        role='region'
        aria-label='Bulk actions'
        className='fixed inset-x-0 bottom-4 z-40 mx-auto flex w-fit max-w-[calc(100vw-2rem)] flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-4 py-3 shadow-xl'
      >
        <span className='mr-2 font-medium text-sm'>
          {plural(households.length, 'household', 'households')} selected
        </span>
        <Button type='button' size='sm' variant='outline' onClick={() => setDialog('email')}>
          <Mail className='mr-2 h-4 w-4' aria-hidden='true' />
          Email save the dates
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type='button' size='sm' variant='outline' disabled={bulkSetSide.isPending}>
              <Users className='mr-2 h-4 w-4' aria-hidden='true' />
              Set side
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align='center' side='top'>
            {GUEST_SIDE_OPTIONS.map((option) => (
              <DropdownMenuItem key={option.value} onSelect={() => setSide(option.value)}>
                {option.label} guests
              </DropdownMenuItem>
            ))}
            <DropdownMenuItem onSelect={() => setSide(null)}>Clear side</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          type='button'
          size='sm'
          variant='outline'
          className='text-destructive'
          onClick={() => setDialog('delete')}
        >
          <Trash2 className='mr-2 h-4 w-4' aria-hidden='true' />
          Delete
        </Button>
        <Button type='button' size='sm' variant='ghost' onClick={onClearSelection}>
          <X className='mr-2 h-4 w-4' aria-hidden='true' />
          Clear
        </Button>
      </div>

      <AlertDialog open={dialog === 'delete'} onOpenChange={closeDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete {plural(households.length, 'household', 'households')}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes {plural(households.length, 'household', 'households')} and{' '}
              {plural(guestCount, 'guest', 'guests')}, along with their RSVPs and answers. This
              cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={bulkDelete.isPending}>Cancel</AlertDialogCancel>
            <Button
              type='button'
              variant='destructive'
              onClick={confirmDelete}
              disabled={bulkDelete.isPending}
            >
              {bulkDelete.isPending
                ? 'Deleting…'
                : `Delete ${plural(households.length, 'household', 'households')}`}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={dialog === 'email'} onOpenChange={closeDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {emailResult ? 'Save the dates sent' : 'Email save the dates?'}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className='space-y-2 text-sm'>
                {emailResult ? (
                  <>
                    <p>
                      {plural(emailResult.sent, 'email', 'emails')} sent
                      {emailResult.failed > 0 ? `, ${emailResult.failed} failed` : ''}.
                    </p>
                    {emailResult.errors.length > 0 && (
                      <ul className='list-disc pl-5 text-destructive'>
                        {emailResult.errors.map((message) => (
                          <li key={message}>{message}</li>
                        ))}
                      </ul>
                    )}
                    {emailResult.skippedNoEmail > 0 && (
                      <p>
                        {plural(emailResult.skippedNoEmail, 'household', 'households')} skipped
                        because no one in them has an email address.
                      </p>
                    )}
                  </>
                ) : (
                  <>
                    <p>
                      This emails {plural(withEmailCount, 'household', 'households')} of the{' '}
                      {households.length} selected, each with their own save-the-date link.
                    </p>
                    {withoutEmailCount > 0 && (
                      <p>
                        {plural(withoutEmailCount, 'household', 'households')} will be skipped
                        because no one in them has an email address.
                      </p>
                    )}
                    <p>
                      One email goes to each household, to its primary contact when they have one.
                    </p>
                    {emailSelected.error && (
                      <p className='text-destructive'>{emailSelected.error.message}</p>
                    )}
                  </>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={emailSelected.isPending}>
              {emailResult ? 'Done' : 'Cancel'}
            </AlertDialogCancel>
            {!emailResult && (
              <Button
                type='button'
                onClick={() => emailSelected.mutate({ householdIds })}
                disabled={emailSelected.isPending || withEmailCount === 0}
              >
                {emailSelected.isPending
                  ? 'Sending…'
                  : `Send to ${plural(withEmailCount, 'household', 'households')}`}
              </Button>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
