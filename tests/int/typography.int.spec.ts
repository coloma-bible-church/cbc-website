import { describe, expect, it } from 'vitest'

import { arrangeEvents } from '@/events/arrange'
import { linkifyText } from '@/events/linkify'
import { type GoogleEvent, normalizeItems } from '@/google/events'
import { fromLocal } from '@/utilities/churchTime'
import { curlyQuotes, paragraphsOf } from '@/utilities/typography'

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

  it('leaves email addresses alone, so they still work when copied', () => {
    expect(curlyQuotes("Write to o'brien@example.com, or the office's address.")).toBe(
      "Write to o'brien@example.com, or the office’s address.",
    )
    // Quotes around an address are the sentence's own
    expect(curlyQuotes(`Email 'office@colomabible.org' or "o'brien@example.com".`)).toBe(
      "Email ‘office@colomabible.org’ or “o'brien@example.com”.",
    )
  })

  it('leaves marks for feet and inches straight, as they are not quotes', () => {
    expect(curlyQuotes(`He's 6' 2" tall`)).toBe(`He’s 6' 2" tall`)
    expect(curlyQuotes(`6'2"`)).toBe(`6'2"`)
    expect(curlyQuotes(`Bring a 9x13" pan and a 6'x8' tarp`)).toBe(
      `Bring a 9x13" pan and a 6'x8' tarp`,
    )
    expect(curlyQuotes(`Tables 30" wide, 72" long. It's 8' long.`)).toBe(
      `Tables 30" wide, 72" long. It’s 8' long.`,
    )
    // But a quote that's open closes after a number, and a letter after one makes an apostrophe
    expect(curlyQuotes(`Read "Psalm 23" and "John 3"`)).toBe('Read “Psalm 23” and “John 3”')
    expect(curlyQuotes(`'Top 10' and 'God's Top 10'`)).toBe('‘Top 10’ and ‘God’s Top 10’')
    expect(curlyQuotes("Room 2's door, in the 1990's")).toBe('Room 2’s door, in the 1990’s')
    for (const text of [`6' 2"`, `"6' 2" tall" man`, `'Top 10'`]) {
      expect(curlyQuotes(curlyQuotes(text))).toBe(curlyQuotes(text))
    }
  })
})

describe('paragraphs an editor typed', () => {
  it('have curly quotes, as titles do', () => {
    expect(
      paragraphsOf(
        `We're glad you're here.\n\nJesus said, "Come to me."\nSee https://example.com/it's.`,
      ),
    ).toEqual([
      'We’re glad you’re here.',
      "Jesus said, “Come to me.” See https://example.com/it's.",
    ])
    expect(paragraphsOf('Plain words')).toEqual(['Plain words'])
    expect(paragraphsOf(null)).toEqual([])
  })
})

describe('the calendar’s words', () => {
  const span = {
    from: fromLocal('2026-12-01', '00:00').toISOString(),
    to: fromLocal('2027-01-01', '00:00').toISOString(),
  }
  const at = (day: string, time: string) => ({ dateTime: fromLocal(day, time).toISOString() })
  const weekly = (series: string, title: string, day: string): GoogleEvent => ({
    id: `${series}_${day}`,
    summary: title,
    recurringEventId: series,
    originalStartTime: at(day, '06:30'),
    start: at(day, '06:30'),
    end: at(day, '07:30'),
  })
  const arrange = (items: GoogleEvent[]) => arrangeEvents(normalizeItems(items), span)

  it('have curly quotes: a weekly service, its canceled date and a one-off event', () => {
    const arranged = arrange([
      ...['2026-12-05', '2026-12-12', '2026-12-26'].map((day) =>
        weekly('men', "Men's Prayer Breakfast", day),
      ),
      {
        id: 'men_2026-12-19',
        status: 'cancelled',
        recurringEventId: 'men',
        originalStartTime: at('2026-12-19', '06:30'),
      },
      {
        id: 'carols',
        summary: `"O Come, All Ye Faithful" Carol Sing`,
        location: "Pastor's House",
        start: at('2026-12-20', '18:00'),
        end: at('2026-12-20', '19:30'),
      },
    ])
    expect(arranged.weekly.map(({ title }) => title)).toEqual(['Men’s Prayer Breakfast'])
    expect(arranged.notMeeting.map(({ title }) => title)).toEqual(['Men’s Prayer Breakfast'])
    expect(arranged.events.map(({ title, location }) => [title, location])).toEqual([
      ['Men’s Prayer Breakfast', undefined],
      ['“O Come, All Ye Faithful” Carol Sing', 'Pastor’s House'],
    ])
  })

  it('are compared as shown, so a date retyped with curly quotes is the service as usual', () => {
    // As a phone types it: the 12th's title, and the series split from the 19th on
    const arranged = arrange([
      ...['2026-12-05', '2026-12-26'].map((day) => weekly('men', "Men's Prayer", day)),
      weekly('men', 'Men’s Prayer', '2026-12-12'),
      weekly('men2', 'Men’s Prayer', '2026-12-19'),
    ])
    expect(arranged.weekly).toEqual([{ title: 'Men’s Prayer', weekday: 6, time: '06:30' }])
    expect(arranged.events).toEqual([])
  })

  it('leave a description’s web and email addresses and measurements as typed, and its links work', () => {
    const typed = [
      `Bring a 9x13" pan. Tables are 30" wide; the tree is 6' 2".`,
      `Sign up at https://example.com/men's-breakfast or "https://example.com/signup".`,
      `Questions? Email o'brien@example.com. It's "potluck" style.`,
    ].join('\n')
    const [event] = arrange([
      {
        id: 'potluck',
        summary: 'Potluck',
        description: typed,
        start: at('2026-12-13', '12:00'),
        end: at('2026-12-13', '13:30'),
      },
    ]).events
    expect(event.description).toBe(
      [
        `Bring a 9x13" pan. Tables are 30" wide; the tree is 6' 2".`,
        `Sign up at https://example.com/men's-breakfast or “https://example.com/signup”.`,
        `Questions? Email o'brien@example.com. It’s “potluck” style.`,
      ].join('\n'),
    )
    // Each address is linked as it was before, never with a quote after it
    expect(linkifyText(event.description!).flatMap(({ href }) => href ?? [])).toEqual(
      linkifyText(typed).flatMap(({ href }) => href ?? []),
    )
    expect(linkifyText(event.description!).map(({ href }) => href)).toContain(
      'https://example.com/signup',
    )
  })
})
