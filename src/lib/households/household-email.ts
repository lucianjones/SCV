/**
 * The address a household's save the date goes to: the primary contact's email when they have
 * one, otherwise the first household member who has an email. Shared by the server (who gets the
 * email) and the guest list (what the confirmation says).
 */
export const chooseHouseholdEmail = (
  guests: Array<{ email: string | null; isPrimaryContact: boolean }>
): string | null => {
  const withEmail = guests.filter((guest) => guest.email?.trim())
  const chosen = withEmail.find((guest) => guest.isPrimaryContact) ?? withEmail[0]
  return chosen?.email?.trim() || null
}
