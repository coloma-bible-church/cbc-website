// The bulletins' addresses on the site. No server code.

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

/**
 * A Sunday's PDF, at the site's own address for it: /bulletins/2026-12-13.pdf. The same whatever
 * the file is stored as, so it never changes, even when an editor replaces the PDF.
 */
export const bulletinPdfPath = (day: string) => `${BULLETINS_PATH}/${day}.pdf`

/** The Sunday, YYYY-MM-DD, of a PDF's name in that address ("2026-12-13.pdf"), or null */
export function parseBulletinPdf(file: string): string | null {
  const day = /^(\d{4}-\d{2}-\d{2})\.pdf$/i.exec(file)?.[1]
  return day && !Number.isNaN(Date.parse(day)) ? day : null
}
