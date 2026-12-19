// Sermon search text, as it's stored and as it's searched for: the same normalizing on both sides,
// so a plain "like" query finds what was typed. No Payload here, so the collection's hooks, the
// sermon list and the site search can all use it.

/** Lowercase text without accents or curly quotes, so a plain "like" query matches it */
export const normalizeSearchText = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
