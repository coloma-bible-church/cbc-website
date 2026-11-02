// @vitest-environment node
import { describe, expect, it } from 'vitest'

import {
  checkAnnouncement,
  MESSAGE_LIMIT,
  normalizeAnnouncement,
  signature,
  summarize,
} from '@/groupme/announcement'

// 11 characters at the end of every message: its own line, the dash and the 9 of the name
const NAME = 'Ann Smith'

describe('checking an announcement', () => {
  it('posts it as written, with its ends trimmed and Windows line endings made plain, then the name', () => {
    expect(checkAnnouncement('  Potluck on Sunday!\r\nBring a dish.\r\n\r\n', NAME)).toEqual({
      text: 'Potluck on Sunday!\nBring a dish.',
      message: 'Potluck on Sunday!\nBring a dish.\n—Ann Smith',
    })
    expect(normalizeAnnouncement('\r\n a\rb \n')).toBe('a\nb')
  })

  it('turns away an empty one', () => {
    expect(checkAnnouncement(' \r\n ', NAME)).toEqual({
      text: '',
      message: '',
      error: 'Write the announcement first.',
    })
  })

  it('takes up to GroupMe’s 1,000 characters with the name, counted once trimmed, and no more', () => {
    expect(MESSAGE_LIMIT).toBe(1000)
    expect(signature(NAME)).toHaveLength(11)
    const longest = 'x'.repeat(MESSAGE_LIMIT - 11)
    expect(checkAnnouncement(` ${longest} \n`, NAME)).toEqual({
      text: longest,
      message: `${longest}\n—Ann Smith`,
    })
    expect(checkAnnouncement(`${longest}y`, NAME).error).toBe(
      'GroupMe takes up to 1,000 characters a message, and this one has 1,001, counting the 11 ' +
        'that sign it with your name. Shorten it, or post it in two parts.',
    )
    // A longer name leaves less room
    expect(checkAnnouncement(longest, 'Annabelle Smith').error).toMatch(/this one has 1,006,/)
  })

  it('counts an emoji as two, so a message is never longer than GroupMe allows', () => {
    expect(checkAnnouncement(`${'😀'.repeat(494)}!`, NAME).error).toBeUndefined()
    expect(checkAnnouncement(`${'😀'.repeat(495)}`, NAME).error).toMatch(/has 1,001,/)
  })
})

describe('summarizing an announcement', () => {
  it('uses its first line, shortened without breaking an emoji', () => {
    expect(summarize('\n Potluck Sunday \nBring a dish.')).toBe('Potluck Sunday')
    expect(summarize('😀'.repeat(100))).toBe(`${'😀'.repeat(79)}…`)
  })
})
