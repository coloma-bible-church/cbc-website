// @vitest-environment node
import { describe, expect, it } from 'vitest'

import {
  BOOKS,
  findBook,
  formatPassage,
  parseReference,
  passageChapters,
  passageRange,
  validatePassage,
  type Passage,
} from '@/sermons/bible'
import { mapPassage } from '@/sermons/importMapping'

const covers = (p: Passage, q: Passage) => {
  const a = passageRange(p)!
  const b = passageRange(q)!
  return a.start <= b.end && a.end >= b.start
}

describe('books', () => {
  it('has the 66 books with chapter counts', () => {
    expect(BOOKS).toHaveLength(66)
    expect(BOOKS.reduce((n, b) => n + b.chapters, 0)).toBe(1189)
  })

  it('finds books by name, code and abbreviation', () => {
    for (const [name, code] of [
      ['John', 'John'],
      ['1 John', '1John'],
      ['1john', '1John'],
      ['I John', '1John'],
      ['Psalm', 'Ps'],
      ['Song of Songs', 'Song'],
      ['1 Cor.', '1Cor'],
      ['Philippians', 'Phil'],
      ['Philemon', 'Phlm'],
      ['The Book of the Twelve', undefined],
    ] as const) {
      expect(findBook(name)?.code, name).toBe(code)
    }
  })
})

describe('parseReference', () => {
  it('reads book, chapter, verse and ranges', () => {
    expect(parseReference('John 3:16')).toMatchObject({
      book: 'John',
      startChapter: 3,
      startVerse: 16,
    })
    expect(parseReference('jn 3:16-18')).toMatchObject({
      book: 'John',
      startChapter: 3,
      startVerse: 16,
      endVerse: 18,
    })
    expect(parseReference('Romans 8')).toMatchObject({ book: 'Rom', startChapter: 8 })
    expect(parseReference('Romans 8-9')).toMatchObject({
      book: 'Rom',
      startChapter: 8,
      endChapter: 9,
    })
    expect(parseReference('1 Pet 4:12–5:11')).toMatchObject({
      book: '1Pet',
      startChapter: 4,
      startVerse: 12,
      endChapter: 5,
      endVerse: 11,
    })
    expect(parseReference('Philemon')).toMatchObject({ book: 'Phlm', startChapter: undefined })
  })

  it("ignores text that isn't a reference", () => {
    expect(parseReference('grace')).toBeUndefined()
    expect(parseReference('love one another')).toBeUndefined()
    expect(parseReference('John 99')).toBeUndefined()
  })
})

describe('passage keys', () => {
  it('matches a verse inside a passage, and not one outside', () => {
    const sermon = { book: 'John', startChapter: 3, startVerse: 1, endVerse: 21 }
    expect(covers(sermon, { book: 'John', startChapter: 3, startVerse: 16 })).toBe(true)
    expect(covers(sermon, { book: 'John', startChapter: 4, startVerse: 1 })).toBe(false)
    expect(covers(sermon, { book: 'Gen', startChapter: 3, startVerse: 16 })).toBe(false)
  })

  it('treats a missing chapter as the whole book and a missing verse as the whole chapter', () => {
    expect(covers({ book: 'Gal' }, { book: 'Gal', startChapter: 5, startVerse: 22 })).toBe(true)
    expect(
      covers({ book: 'Gal', startChapter: 5 }, { book: 'Gal', startChapter: 5, startVerse: 22 }),
    ).toBe(true)
    expect(
      covers({ book: 'Gal', startChapter: 5 }, { book: 'Gal', startChapter: 6, startVerse: 1 }),
    ).toBe(false)
  })

  it('handles passages that cross chapters', () => {
    const sermon = { book: 'Josh', startChapter: 16, startVerse: 1, endChapter: 17, endVerse: 18 }
    expect(covers(sermon, { book: 'Josh', startChapter: 17, startVerse: 2 })).toBe(true)
    expect(covers(sermon, { book: 'Josh', startChapter: 17, startVerse: 19 })).toBe(false)
    expect(passageChapters(sermon)).toEqual([6016, 6017])
  })

  it('formats passages for display', () => {
    expect(formatPassage({ book: 'John', startChapter: 3, startVerse: 16, endVerse: 21 })).toBe(
      'John 3:16–21',
    )
    expect(formatPassage({ book: 'Rom', startChapter: 8 })).toBe('Romans 8')
    expect(
      formatPassage({
        book: 'Josh',
        startChapter: 16,
        startVerse: 1,
        endChapter: 17,
        endVerse: 18,
      }),
    ).toBe('Joshua 16:1–17:18')
    expect(formatPassage({ book: 'Phlm' })).toBe('Philemon')
  })
})

describe('validatePassage', () => {
  it('passes whole books, chapters, verse ranges and passages across chapters', () => {
    for (const passage of [
      { book: 'Phlm' },
      { book: 'Rom', startChapter: 8 },
      { book: 'Rom', startChapter: 8, endChapter: 9 },
      { book: 'John', startChapter: 3, startVerse: 16 },
      { book: 'John', startChapter: 3, startVerse: 16, endVerse: 21 },
      { book: 'John', startChapter: 3, startVerse: 16, endChapter: 3, endVerse: 21 },
      // "John 3:1–16": the verses to 16 of the chapter
      { book: 'John', startChapter: 3, endVerse: 16 },
      { book: '1Pet', startChapter: 4, startVerse: 12, endChapter: 5, endVerse: 11 },
      // A later chapter may end at a lower verse
      { book: 'Josh', startChapter: 16, startVerse: 10, endChapter: 17, endVerse: 2 },
      { book: 'Jude', startChapter: 1, startVerse: 3 },
      { book: 'Ps', startChapter: 150 },
    ] satisfies Passage[]) {
      expect(validatePassage(passage), formatPassage(passage)).toEqual({})
    }
    expect(validatePassage(null)).toEqual({})
  })

  it('turns away a chapter the book doesn’t have, at the number to fix', () => {
    expect(validatePassage({ book: 'Jude', startChapter: 3 })).toEqual({
      startChapter: 'Jude has only 1 chapter.',
    })
    expect(validatePassage({ book: 'Rom', startChapter: 16, endChapter: 17 })).toEqual({
      endChapter: 'Romans has only 16 chapters.',
    })
    expect(validatePassage({ book: 'Ps', startChapter: 151 })).toEqual({
      startChapter: 'Psalms has only 150 chapters.',
    })
  })

  it('asks for the chapter a verse is in', () => {
    expect(validatePassage({ book: 'Jude', startVerse: 16 })).toEqual({
      startVerse: 'Give the chapter for verse 16.',
    })
    expect(validatePassage({ book: 'John', startVerse: 16, endVerse: 18 })).toEqual({
      startVerse: 'Give the chapter for verse 16.',
      endVerse: 'Give the chapter for verse 18.',
    })
    expect(validatePassage({ book: 'John', endChapter: 4, endVerse: 2 })).toEqual({
      endChapter: 'Give the start chapter too.',
    })
  })

  it('turns away a passage that ends before it starts', () => {
    expect(validatePassage({ book: 'Rom', startChapter: 9, endChapter: 8 })).toEqual({
      endChapter: 'The passage ends before it starts.',
    })
    expect(
      validatePassage({ book: 'John', startChapter: 3, startVerse: 21, endVerse: 16 }),
    ).toEqual({ endVerse: 'The passage ends before it starts.' })
    expect(
      validatePassage({
        book: 'John',
        startChapter: 3,
        startVerse: 21,
        endChapter: 3,
        endVerse: 16,
      }),
    ).toEqual({ endVerse: 'The passage ends before it starts.' })
  })

  it('passes every passage the import makes from the old site', () => {
    // mapPassage mends or drops what these turn away, so imported sermons publish as they are
    const cms = (book: string, sc = '', sv = '', ec = '', ev = '') => ({
      book,
      start: { chapter: sc, verse: sv },
      end: { chapter: ec, verse: ev },
    })
    for (const old of [
      cms('Jude', '', '3'),
      cms('Jude', '3'),
      cms('John', '', '16'),
      cms('John', '', '16', '', '18'),
      cms('1 Peter', '', '4', '1', '4'),
      cms('Romans', '9', '', '8'),
      cms('Romans', '16', '', '17'),
      cms('John', '3', '21', '', '16'),
      cms('John', '3', '21', '3', '16'),
      cms('Ephesians', '2', '1', '1', '22'),
      cms('Psalms', '151'),
    ]) {
      const { passage } = mapPassage(old)
      expect(validatePassage(passage), JSON.stringify(old)).toEqual({})
    }
  })
})
