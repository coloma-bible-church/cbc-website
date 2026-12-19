// The 66 books of the Protestant canon, in order, with chapter counts and common abbreviations
export const BOOKS = [
  { code: 'Gen', name: 'Genesis', chapters: 50, aliases: ['ge', 'gn'] },
  { code: 'Exod', name: 'Exodus', chapters: 40, aliases: ['ex', 'exo'] },
  { code: 'Lev', name: 'Leviticus', chapters: 27, aliases: ['le', 'lv'] },
  { code: 'Num', name: 'Numbers', chapters: 36, aliases: ['nu', 'nm', 'nb'] },
  { code: 'Deut', name: 'Deuteronomy', chapters: 34, aliases: ['de', 'dt'] },
  { code: 'Josh', name: 'Joshua', chapters: 24, aliases: ['jos', 'jsh'] },
  { code: 'Judg', name: 'Judges', chapters: 21, aliases: ['jdg', 'jg', 'jdgs'] },
  { code: 'Ruth', name: 'Ruth', chapters: 4, aliases: ['rth', 'ru'] },
  { code: '1Sam', name: '1 Samuel', chapters: 31, aliases: ['1sa', '1 sam', 'i samuel'] },
  { code: '2Sam', name: '2 Samuel', chapters: 24, aliases: ['2sa', '2 sam', 'ii samuel'] },
  { code: '1Kgs', name: '1 Kings', chapters: 22, aliases: ['1ki', '1 kgs', 'i kings'] },
  { code: '2Kgs', name: '2 Kings', chapters: 25, aliases: ['2ki', '2 kgs', 'ii kings'] },
  { code: '1Chr', name: '1 Chronicles', chapters: 29, aliases: ['1ch', '1 chron', 'i chronicles'] },
  {
    code: '2Chr',
    name: '2 Chronicles',
    chapters: 36,
    aliases: ['2ch', '2 chron', 'ii chronicles'],
  },
  { code: 'Ezra', name: 'Ezra', chapters: 10, aliases: ['ezr'] },
  { code: 'Neh', name: 'Nehemiah', chapters: 13, aliases: ['ne'] },
  { code: 'Esth', name: 'Esther', chapters: 10, aliases: ['est', 'es'] },
  { code: 'Job', name: 'Job', chapters: 42, aliases: ['jb'] },
  { code: 'Ps', name: 'Psalms', chapters: 150, aliases: ['psalm', 'psa', 'pss', 'psm'] },
  { code: 'Prov', name: 'Proverbs', chapters: 31, aliases: ['pr', 'prv'] },
  { code: 'Eccl', name: 'Ecclesiastes', chapters: 12, aliases: ['ecc', 'ec', 'qoh'] },
  {
    code: 'Song',
    name: 'Song of Solomon',
    chapters: 8,
    aliases: ['song of songs', 'sos', 'canticles'],
  },
  { code: 'Isa', name: 'Isaiah', chapters: 66, aliases: ['is'] },
  { code: 'Jer', name: 'Jeremiah', chapters: 52, aliases: ['je', 'jr'] },
  { code: 'Lam', name: 'Lamentations', chapters: 5, aliases: ['la'] },
  { code: 'Ezek', name: 'Ezekiel', chapters: 48, aliases: ['eze', 'ezk'] },
  { code: 'Dan', name: 'Daniel', chapters: 12, aliases: ['da', 'dn'] },
  { code: 'Hos', name: 'Hosea', chapters: 14, aliases: ['ho'] },
  { code: 'Joel', name: 'Joel', chapters: 3, aliases: ['jl'] },
  { code: 'Amos', name: 'Amos', chapters: 9, aliases: ['am'] },
  { code: 'Obad', name: 'Obadiah', chapters: 1, aliases: ['ob'] },
  { code: 'Jonah', name: 'Jonah', chapters: 4, aliases: ['jon', 'jnh'] },
  { code: 'Mic', name: 'Micah', chapters: 7, aliases: ['mc'] },
  { code: 'Nah', name: 'Nahum', chapters: 3, aliases: ['na'] },
  { code: 'Hab', name: 'Habakkuk', chapters: 3, aliases: ['hb'] },
  { code: 'Zeph', name: 'Zephaniah', chapters: 3, aliases: ['zep', 'zp'] },
  { code: 'Hag', name: 'Haggai', chapters: 2, aliases: ['hg'] },
  { code: 'Zech', name: 'Zechariah', chapters: 14, aliases: ['zec', 'zc'] },
  { code: 'Mal', name: 'Malachi', chapters: 4, aliases: ['ml'] },
  { code: 'Matt', name: 'Matthew', chapters: 28, aliases: ['mt'] },
  { code: 'Mark', name: 'Mark', chapters: 16, aliases: ['mrk', 'mk', 'mr'] },
  { code: 'Luke', name: 'Luke', chapters: 24, aliases: ['luk', 'lk'] },
  { code: 'John', name: 'John', chapters: 21, aliases: ['jhn', 'jn'] },
  { code: 'Acts', name: 'Acts', chapters: 28, aliases: ['act', 'ac'] },
  { code: 'Rom', name: 'Romans', chapters: 16, aliases: ['ro', 'rm'] },
  { code: '1Cor', name: '1 Corinthians', chapters: 16, aliases: ['1co', '1 cor', 'i corinthians'] },
  {
    code: '2Cor',
    name: '2 Corinthians',
    chapters: 13,
    aliases: ['2co', '2 cor', 'ii corinthians'],
  },
  { code: 'Gal', name: 'Galatians', chapters: 6, aliases: ['ga'] },
  { code: 'Eph', name: 'Ephesians', chapters: 6, aliases: ['ephes'] },
  { code: 'Phil', name: 'Philippians', chapters: 4, aliases: ['php', 'pp'] },
  { code: 'Col', name: 'Colossians', chapters: 4, aliases: ['co'] },
  {
    code: '1Thess',
    name: '1 Thessalonians',
    chapters: 5,
    aliases: ['1th', '1 thess', 'i thessalonians'],
  },
  {
    code: '2Thess',
    name: '2 Thessalonians',
    chapters: 3,
    aliases: ['2th', '2 thess', 'ii thessalonians'],
  },
  { code: '1Tim', name: '1 Timothy', chapters: 6, aliases: ['1ti', '1 tim', 'i timothy'] },
  { code: '2Tim', name: '2 Timothy', chapters: 4, aliases: ['2ti', '2 tim', 'ii timothy'] },
  { code: 'Titus', name: 'Titus', chapters: 3, aliases: ['tit'] },
  { code: 'Phlm', name: 'Philemon', chapters: 1, aliases: ['philem', 'phm'] },
  { code: 'Heb', name: 'Hebrews', chapters: 13, aliases: ['he'] },
  { code: 'Jas', name: 'James', chapters: 5, aliases: ['jam', 'jm'] },
  { code: '1Pet', name: '1 Peter', chapters: 5, aliases: ['1pe', '1 pet', 'i peter'] },
  { code: '2Pet', name: '2 Peter', chapters: 3, aliases: ['2pe', '2 pet', 'ii peter'] },
  { code: '1John', name: '1 John', chapters: 5, aliases: ['1jn', '1 jn', 'i john'] },
  { code: '2John', name: '2 John', chapters: 1, aliases: ['2jn', '2 jn', 'ii john'] },
  { code: '3John', name: '3 John', chapters: 1, aliases: ['3jn', '3 jn', 'iii john'] },
  { code: 'Jude', name: 'Jude', chapters: 1, aliases: ['jud'] },
  { code: 'Rev', name: 'Revelation', chapters: 22, aliases: ['re', 'revelations', 'apocalypse'] },
] as const

export type BookCode = (typeof BOOKS)[number]['code']

/** 1-based position in the canon, used in the numeric passage keys */
export const bookIndex = (code: string): number => BOOKS.findIndex((b) => b.code === code) + 1

export const bookByCode = (code: string) => BOOKS.find((b) => b.code === code)

const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[.]/g, '')
    .replace(/^(first|1st)\s+/, '1 ')
    .replace(/^(second|2nd)\s+/, '2 ')
    .replace(/^(third|3rd)\s+/, '3 ')
    .replace(/\s+/g, ' ')
    .trim()

const lookup = new Map<string, (typeof BOOKS)[number]>()
for (const book of BOOKS) {
  for (const key of [book.code, book.name, ...book.aliases]) {
    lookup.set(normalize(key), book)
    lookup.set(normalize(key).replace(/ /g, ''), book)
  }
}

/** Finds a book by name, code or common abbreviation ("1 Cor", "Psalm", "song of songs") */
export function findBook(name: string) {
  const n = normalize(name)
  return lookup.get(n) ?? lookup.get(n.replace(/ /g, ''))
}

export type Passage = {
  book: string
  startChapter?: number | null
  startVerse?: number | null
  endChapter?: number | null
  endVerse?: number | null
}

/** The numbers of a passage an editor fills in */
export type PassageNumber = 'startChapter' | 'startVerse' | 'endChapter' | 'endVerse'

/**
 * What's wrong with a passage as an editor entered it, by the number to fix, or nothing: a chapter
 * the book doesn't have, a verse or end chapter without the chapter it starts in, or an end before
 * the start. Verse numbers are only checked against each other: the books' verse counts aren't
 * here.
 */
export function validatePassage(
  p: Partial<Passage> | null | undefined,
): Partial<Record<PassageNumber, string>> {
  const problems: Partial<Record<PassageNumber, string>> = {}
  if (!p) return problems
  const { startChapter, startVerse, endChapter, endVerse } = p
  const book = p.book ? bookByCode(p.book) : undefined
  const notInBook = (chapter?: number | null) => book && chapter != null && chapter > book.chapters
  const only =
    book && `${book.name} has only ${book.chapters} chapter${book.chapters === 1 ? '' : 's'}.`
  const endsFirst = 'The passage ends before it starts.'

  if (notInBook(startChapter)) problems.startChapter = only
  if (notInBook(endChapter)) problems.endChapter = only
  if (startChapter == null) {
    if (startVerse != null) problems.startVerse = `Give the chapter for verse ${startVerse}.`
    if (endChapter != null) problems.endChapter ??= 'Give the start chapter too.'
    else if (endVerse != null) problems.endVerse = `Give the chapter for verse ${endVerse}.`
    return problems
  }
  if (endChapter != null && endChapter < startChapter) problems.endChapter ??= endsFirst
  const sameChapter = endChapter == null || endChapter === startChapter
  if (sameChapter && startVerse != null && endVerse != null && endVerse < startVerse) {
    problems.endVerse = endsFirst
  }
  return problems
}

/** One number per verse position: book * 1,000,000 + chapter * 1,000 + verse */
const key = (book: number, chapter: number, verse: number) =>
  book * 1_000_000 + chapter * 1_000 + verse

/**
 * The range of verse keys a passage covers. A missing chapter means the whole book, a missing
 * verse the whole chapter, and a missing end the same chapter (or verse) as the start.
 */
export function passageRange(p: Passage): { start: number; end: number } | undefined {
  const b = bookIndex(p.book)
  if (!b) return undefined
  const sc = p.startChapter ?? undefined
  const sv = sc === undefined ? undefined : (p.startVerse ?? undefined)
  const ec = p.endChapter ?? sc
  const ev = p.endVerse ?? (p.endChapter != null ? undefined : sv)
  return {
    start: key(b, sc ?? 0, sv ?? 0),
    end: key(b, ec ?? 999, ev ?? 999),
  }
}

/** Chapter keys (book * 1,000 + chapter) for every chapter a passage touches; none for a whole book */
export function passageChapters(p: Passage): number[] {
  const b = bookIndex(p.book)
  if (!b || p.startChapter == null) return []
  const last = Math.max(p.endChapter ?? p.startChapter, p.startChapter)
  const chapters: number[] = []
  for (let c = p.startChapter; c <= last && chapters.length < 200; c++) chapters.push(b * 1_000 + c)
  return chapters
}

/** "John 3:16–21", "Romans 8", "1 Peter 4:12–5:11", "Philemon" */
export function formatPassage(p: Passage): string {
  const name = bookByCode(p.book)?.name ?? p.book
  if (p.startChapter == null) return name
  let s = `${name} ${p.startChapter}`
  if (p.startVerse != null) s += `:${p.startVerse}`
  const sameChapter = p.endChapter == null || p.endChapter === p.startChapter
  if (!sameChapter) {
    s += `–${p.endChapter}`
    if (p.endVerse != null) s += `:${p.endVerse}`
  } else if (p.endVerse != null && p.endVerse !== p.startVerse) {
    s += p.startVerse != null ? `–${p.endVerse}` : `:1–${p.endVerse}`
  }
  return s
}

/**
 * Parses a reference typed by a visitor: "John 3:16", "jn 3:16-18", "Romans 8", "1 Cor 13",
 * "Philemon". Returns undefined when the text isn't a Bible reference.
 */
export function parseReference(text: string): Passage | undefined {
  const m =
    /^\s*((?:[123]|i{1,3})?\s*[a-z][a-z .]*?)\s*(?:(\d{1,3})(?:\s*:\s*(\d{1,3}))?(?:\s*[-–—]\s*(\d{1,3})(?:\s*:\s*(\d{1,3}))?)?)?\s*$/i.exec(
      text,
    )
  if (!m) return undefined
  const book = findBook(m[1].replace(/^(i{1,3})\s+/i, (r) => `${r.trim().length} `))
  if (!book) return undefined
  const startChapter = m[2] ? Number(m[2]) : undefined
  const startVerse = m[3] ? Number(m[3]) : undefined
  let endChapter: number | undefined
  let endVerse: number | undefined
  if (m[4] !== undefined) {
    // "3:16-18" is a verse range; "3-5" a chapter range; "3:16-4:2" crosses chapters
    if (m[5] !== undefined) {
      endChapter = Number(m[4])
      endVerse = Number(m[5])
    } else if (startVerse !== undefined) {
      endVerse = Number(m[4])
    } else {
      endChapter = Number(m[4])
    }
  }
  if (startChapter !== undefined && (startChapter < 1 || startChapter > book.chapters))
    return undefined
  return { book: book.code, startChapter, startVerse, endChapter, endVerse }
}
