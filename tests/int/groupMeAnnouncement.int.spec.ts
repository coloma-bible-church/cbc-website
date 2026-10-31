// @vitest-environment node
import { describe, expect, it } from 'vitest'

import {
  checkAnnouncement,
  MESSAGE_LIMIT,
  normalizeAnnouncement,
  summarize,
} from '@/groupme/announcement'

describe('checking an announcement', () => {
  it('posts it as written, with its ends trimmed and Windows line endings made plain', () => {
    expect(checkAnnouncement('  Potluck on Sunday!\r\nBring a dish.\r\n\r\n')).toEqual({
      text: 'Potluck on Sunday!\nBring a dish.',
    })
    expect(normalizeAnnouncement('\r\n a\rb \n')).toBe('a\nb')
  })

  it('turns away an empty one', () => {
    expect(checkAnnouncement(' \r\n ')).toEqual({
      text: '',
      error: 'Write the announcement first.',
    })
  })

  it('takes up to GroupMe’s 1,000 characters, counted once trimmed, and no more', () => {
    expect(MESSAGE_LIMIT).toBe(1000)
    const longest = 'x'.repeat(MESSAGE_LIMIT)
    expect(checkAnnouncement(` ${longest} \n`)).toEqual({ text: longest })
    expect(checkAnnouncement(`${longest}y`).error).toBe(
      'GroupMe takes up to 1,000 characters a message, and this announcement has 1,001. ' +
        'Shorten it, or post it in two parts.',
    )
  })

  it('counts an emoji as two, so a message is never longer than GroupMe allows', () => {
    expect(checkAnnouncement('😀'.repeat(500)).error).toBeUndefined()
    expect(checkAnnouncement(`${'😀'.repeat(500)}!`).error).toMatch(/has 1,001\./)
  })
})

describe('summarizing an announcement', () => {
  it('uses its first line, shortened without breaking an emoji', () => {
    expect(summarize('\n Potluck Sunday \nBring a dish.')).toBe('Potluck Sunday')
    expect(summarize('😀'.repeat(100))).toBe(`${'😀'.repeat(79)}…`)
  })
})
