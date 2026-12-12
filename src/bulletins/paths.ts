// The bulletins page's addresses. No server code.

export const BULLETINS_PATH = '/bulletins'

/** The list's address: /bulletins for the first page, /bulletins?page=2 for the others */
export const bulletinsPath = (page = 1) =>
  page > 1 ? `${BULLETINS_PATH}?page=${page}` : BULLETINS_PATH

/** The page number from the address's ?page=, 1 when it's missing or not a whole number */
export function parseBulletinPage(value: string | string[] | undefined): number {
  const text = Array.isArray(value) ? value[0] : value
  const page = text && /^\d{1,6}$/.test(text) ? Number(text) : 1
  return page >= 1 ? page : 1
}
