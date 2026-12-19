/**
 * An entry's changed fields as the admin shows them, on the dashboard's Recent activity and in the
 * Activity list alike: "title, passages". Empty when none changed, as when someone signs in.
 */
export const fieldList = (names: readonly string[] | null | undefined): string =>
  names?.length ? names.join(', ') : ''
