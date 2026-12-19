// Words as the site shows them: titles with typographic quotes, and what editors type in
// paragraphs. The old site's sermons, and what editors type, mix straight apostrophes and quotes
// with curly ones ("God's Love", "God’s Love"), so the same title could look two ways. What's stored
// stays as it was typed; only what visitors see is changed.

// A web or email address, which is left exactly as it is, so it still works when copied. A web
// address ends before a space or a double quote, and before a single quote or punctuation that ends
// it, as in a sentence. An email address starts with a letter or digit, so a quote before it is the
// sentence's own, and may have an apostrophe before the @ (o'brien@example.com).
const ADDRESS =
  /\b(?:https?:\/\/|www\.)[^\s<>"“”]*[^\s<>"“”'’‘.,;:!?)\]}]|[\p{L}\p{N}][\p{L}\p{N}!#$%&'*+\/=?^_`{|}~.-]*@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/giu

// What an opening quote follows: nothing, a space, an opening bracket, a dash or an opening quote
const OPENS = /^$|[\s([{<\-‐–—“‘]/u

// Words that start with an apostrophe for letters left out, rather than an opening quote: "’Twas",
// "’Tis So Sweet", "’Neath the Old Olive Trees", "rock ’n’ roll". Not when a quote closes right
// after the word, as in "‘Round’", and not "Till" or "Cause", which are words of their own.
const ELIDED = new Set([
  'bout',
  'em',
  'gainst',
  'mid',
  'midst',
  'mongst',
  'n',
  'neath',
  'round',
  'til',
  'tis',
  'twas',
  'tween',
  'twere',
  'twill',
  'twixt',
  'twould',
])

// Whether an apostrophe at the start of a word stands for what's left out: the start of an elided
// word, or a year's first two digits ("’26", "the ’90s")
function elided(rest: string): boolean {
  if (/^\d{2}s?(?![\p{L}\p{N}])/u.test(rest)) return true
  const word = /^\p{L}+/u.exec(rest)?.[0]
  if (!word || !ELIDED.has(word.toLowerCase())) return false
  return word.toLowerCase() === 'n' || !/^['’]/.test(rest.slice(word.length))
}

// Whether a quote opened before this point is still open: the last opening quote of its kind comes
// after the last closing one. A ’ between letters is an apostrophe (“God’s”), which closes nothing.
function stillOpen(shown: string, char: '"' | "'"): boolean {
  if (char === '"') return shown.lastIndexOf('“') > shown.lastIndexOf('”')
  const opened = shown.lastIndexOf('‘')
  return opened >= 0 && !/’(?!\p{L})/u.test(shown.slice(opened + 1))
}

// Whether a straight quote right after a digit is a mark for feet or inches (6' 2", a 9x13" pan),
// which stays straight, as curly ones are quotes, not measurements. It's an apostrophe before a
// letter ("the 1990's", but not 6'x8'), and it closes a quote still open ("‘Top 10'", “Psalm 23").
function measure(char: '"' | "'", after: string, shown: string): boolean {
  if (char === "'" && /^\p{L}/u.test(after) && !/^[x×]\d/iu.test(after)) return false
  return !stillOpen(shown, char)
}

/**
 * A title with typographic apostrophes and quotes: "God's 'Good' News" is “God’s ‘Good’ News”.
 * Curly ones stay as they are, so applying it twice changes nothing, and so do web and email
 * addresses, and marks for feet and inches (6' 2"). For what visitors see; what's stored keeps what
 * was typed.
 */
export function curlyQuotes(text: string): string {
  if (!/['"]/.test(text)) return text
  const addresses = [...text.matchAll(ADDRESS)].map(({ 0: match, index }) => ({
    start: index,
    end: index + match.length,
  }))

  let shown = ''
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (
      (char !== "'" && char !== '"') ||
      addresses.some(({ start, end }) => index >= start && index < end)
    ) {
      shown += char
      continue
    }
    // A quote opens after a space or the like, or a quote just opened (“‘Good’ News”), and before
    // what it quotes. Anything else closes, and a closing single quote is also an apostrophe, except
    // a mark for feet or inches after a digit, which stays as it is.
    const after = text.slice(index + 1)
    const before = shown.slice(-1)
    const opening = OPENS.test(before) && /^\S/.test(after)
    if (!opening && /\d/.test(before) && measure(char, after, shown)) shown += char
    else if (char === '"') shown += opening ? '“' : '”'
    else shown += opening && !elided(after) ? '‘' : '’'
  }
  return shown
}

/**
 * Words an editor typed, as paragraphs: a blank line starts a new one, and a single line break is a
 * space. Quotes and apostrophes are curly (curlyQuotes), as in every title. The shared Paragraphs
 * component (src/components/Paragraphs) draws them.
 */
export const paragraphsOf = (text: string | null | undefined): string[] =>
  (text ?? '')
    .split(/\n\s*\n/)
    .map((paragraph) => curlyQuotes(paragraph.replace(/\s*\n\s*/g, ' ').trim()))
    .filter(Boolean)
