import { describe, expect, it } from 'vitest'

import { curlyQuotes } from '@/utilities/typography'

describe('titles with typographic apostrophes and quotes', () => {
  it('curls apostrophes inside and at the end of words', () => {
    expect(curlyQuotes("God's Love")).toBe('God’s Love')
    expect(curlyQuotes("Don't Lose Heart")).toBe('Don’t Lose Heart')
    expect(curlyQuotes("Moses' Song")).toBe('Moses’ Song')
    expect(curlyQuotes("O'Brien")).toBe('O’Brien')
    expect(curlyQuotes("The 1990's")).toBe('The 1990’s')
  })

  it('opens and closes quotes, at the start of a title too', () => {
    expect(curlyQuotes('"Come and See"')).toBe('“Come and See”')
    expect(curlyQuotes("'Come and See'")).toBe('‘Come and See’')
    expect(curlyQuotes('Jesus Said, "I Am the Door."')).toBe('Jesus Said, “I Am the Door.”')
    expect(curlyQuotes('The "I Am" Sayings (Part 2)')).toBe('The “I Am” Sayings (Part 2)')
    expect(curlyQuotes('("Abba")')).toBe('(“Abba”)')
    expect(curlyQuotes('Psalm 23—"The Lord Is My Shepherd"')).toBe(
      'Psalm 23—“The Lord Is My Shepherd”',
    )
  })

  it('nests quotes in quotes', () => {
    expect(curlyQuotes(`"The 'Good' News"`)).toBe('“The ‘Good’ News”')
    expect(curlyQuotes(`"'Good' News"`)).toBe('“‘Good’ News”')
    expect(curlyQuotes(`'"Hosanna"'`)).toBe('‘“Hosanna”’')
    expect(curlyQuotes(`"Who Do You Say I Am?" 'Peter's Answer'`)).toBe(
      '“Who Do You Say I Am?” ‘Peter’s Answer’',
    )
  })

  it('gives words and years with letters left out an apostrophe, not an opening quote', () => {
    expect(curlyQuotes("'Twas the Night")).toBe('’Twas the Night')
    expect(curlyQuotes("'Tis So Sweet to Trust in Jesus")).toBe('’Tis So Sweet to Trust in Jesus')
    expect(curlyQuotes("'TIS SO SWEET")).toBe('’TIS SO SWEET')
    expect(curlyQuotes("'Neath the Old Olive Trees")).toBe('’Neath the Old Olive Trees')
    expect(curlyQuotes("Rock 'n' Roll")).toBe('Rock ’n’ Roll')
    expect(curlyQuotes("Vacation Bible School '26")).toBe('Vacation Bible School ’26')
    expect(curlyQuotes("Hymns of the '90s")).toBe('Hymns of the ’90s')
    expect(curlyQuotes(`"'Tis Finished"`)).toBe('“’Tis Finished”')
    // A quoted word that only looks like one, and a quoted year
    expect(curlyQuotes("'Round' or 'Square'")).toBe('‘Round’ or ‘Square’')
    expect(curlyQuotes("'Till We Meet Again'")).toBe('‘Till We Meet Again’')
    expect(curlyQuotes("'Cause and Effect'")).toBe('‘Cause and Effect’')
    expect(curlyQuotes("The Year '2026'")).toBe('The Year ‘2026’')
  })

  it('keeps curly ones, so the same title looks the same whichever way it was typed', () => {
    expect(curlyQuotes('God’s Love')).toBe(curlyQuotes("God's Love"))
    expect(curlyQuotes('“God’s ‘Good’ News”')).toBe('“God’s ‘Good’ News”')
    expect(curlyQuotes(`“God's 'Good' News"`)).toBe('“God’s ‘Good’ News”')
    for (const title of ['\'Tis "So" Sweet', `"'Good' News"`, "God's Love", 'Plain']) {
      expect(curlyQuotes(curlyQuotes(title))).toBe(curlyQuotes(title))
    }
  })

  it('leaves web addresses alone', () => {
    expect(curlyQuotes("See https://example.com/god's-love?q='x'&page=2 for more")).toBe(
      "See https://example.com/god's-love?q='x'&page=2 for more",
    )
    // Quotes around an address are the title's own
    expect(curlyQuotes('"https://example.com/sermons"')).toBe('“https://example.com/sermons”')
    expect(curlyQuotes("'www.example.com/god's-love'")).toBe("‘www.example.com/god's-love’")
  })

  it('leaves text without straight quotes as it is', () => {
    expect(curlyQuotes('')).toBe('')
    expect(curlyQuotes('Sermon on the Mount Cont.')).toBe('Sermon on the Mount Cont.')
    // A quote on its own, or between spaces, closes
    expect(curlyQuotes('"')).toBe('”')
    expect(curlyQuotes("Before ' After")).toBe('Before ’ After')
  })
})
