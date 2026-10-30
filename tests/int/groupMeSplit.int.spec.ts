// @vitest-environment node
import { describe, expect, it } from 'vitest'

import {
  checkAnnouncement,
  MAX_LENGTH,
  MESSAGE_LIMIT,
  normalizeAnnouncement,
  splitAnnouncement,
  summarize,
} from '@/groupme/split'

// A sentence of short words, exactly n characters long with its full stop
function sentence(n: number): string {
  const words = 'Bring a dish to share '.repeat(Math.ceil(n / 22)).slice(0, n - 1)
  return `${words.replace(/ $/, 's')}.`
}

// A paragraph of sentences of these lengths
const paragraph = (...lengths: number[]) => lengths.map(sentence).join(' ')

// Everything but whitespace, in order: what splitting must never lose or reorder
const ink = (text: string) => text.replace(/\s+/g, '')

// Half of an emoji (a surrogate pair) without the other half
const BROKEN_EMOJI = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

function expectWellSplit(text: string, parts: string[]) {
  for (const part of parts) {
    expect(part.length).toBeGreaterThan(0)
    expect(part.length).toBeLessThanOrEqual(MESSAGE_LIMIT)
    expect(part).toBe(part.trim())
    expect(part).not.toMatch(BROKEN_EMOJI)
  }
  expect(ink(parts.join(''))).toBe(ink(text))
}

describe('splitting an announcement into GroupMe messages', () => {
  it('posts a short one as it is, with its ends trimmed and Windows line endings made plain', () => {
    expect(splitAnnouncement('  Potluck on Sunday!\r\nBring a dish.\r\n\r\n')).toEqual([
      'Potluck on Sunday!\nBring a dish.',
    ])
    expect(normalizeAnnouncement('\r\n a\rb \n')).toBe('a\nb')
    expect(splitAnnouncement(' \n ')).toEqual([])
  })

  it('fits exactly 1,000 characters in one message, and splits at 1,001', () => {
    expect(sentence(MESSAGE_LIMIT)).toHaveLength(MESSAGE_LIMIT)
    expect(splitAnnouncement(sentence(MESSAGE_LIMIT))).toEqual([sentence(MESSAGE_LIMIT)])
    const long = sentence(MESSAGE_LIMIT + 1)
    const parts = splitAnnouncement(long)
    expect(parts).toHaveLength(2)
    expectWellSplit(long, parts)
  })

  it('splits between paragraphs, keeping as many whole paragraphs together as fit', () => {
    const [a, b, c] = [paragraph(150, 150), paragraph(300), paragraph(300, 300)]
    const text = [a, b, c].join('\n\n')
    expect(splitAnnouncement(text)).toEqual([`${a}\n\n${b}`, c])
  })

  it('splits a long paragraph between sentences', () => {
    const sentences = [400, 400, 400, 400].map(sentence)
    const parts = splitAnnouncement(sentences.join(' '))
    expect(parts).toEqual([sentences.slice(0, 2).join(' '), sentences.slice(2).join(' ')])
  })

  it('keeps a short heading with the start of a paragraph that has to be split anyway', () => {
    const body = paragraph(400, 400, 400)
    const parts = splitAnnouncement(`Church picnic\n\n${body}`)
    expect(parts).toHaveLength(2)
    expect(parts[0]).toBe(`Church picnic\n\n${paragraph(400, 400)}`)
    expect(parts[1]).toBe(sentence(400))
  })

  it('breaks a list between its lines', () => {
    const lines = Array.from({ length: 60 }, (_, i) => `- Item ${i + 1}: bring chairs and tables`)
    const parts = splitAnnouncement(lines.join('\n'))
    expect(parts.length).toBeGreaterThan(1)
    // Every message is whole lines of the list, in order
    expect(parts.flatMap((part) => part.split('\n'))).toEqual(lines)
  })

  it('breaks between words when a sentence is longer than a message', () => {
    const text = 'word '.repeat(450).trim()
    const parts = splitAnnouncement(text)
    expectWellSplit(text, parts)
    for (const part of parts) expect(part).toMatch(/^word( word)*$/)
  })

  it('cuts a link longer than a message, without breaking an emoji in two', () => {
    const link = `https://example.org/${'a'.repeat(1200)}`
    const text = `See ${link} for details`
    expectWellSplit(text, splitAnnouncement(text))

    // Character 1,000 is the first half of an emoji, so the cut comes before it
    const emoji = `a${'😀'.repeat(600)}`
    const parts = splitAnnouncement(emoji)
    expect(parts[0]).toHaveLength(MESSAGE_LIMIT - 1)
    expectWellSplit(emoji, parts)
  })

  it('never loses, reorders or overfills anything', () => {
    const text = [
      'Upcoming events',
      paragraph(120, 340, 90, 610),
      Array.from({ length: 30 }, (_, i) => `${i + 1}. Volunteer slot`).join('\n'),
      `Sign up at https://example.org/${'x'.repeat(1100)} today!`,
      paragraph(980),
      '“Is this the end?” she asked. (It is.) Thanks!',
    ].join('\n\n')
    expectWellSplit(text, splitAnnouncement(text))
  })
})

describe('checking an announcement', () => {
  it('turns away an empty one or one over 5,000 characters, and splits the rest', () => {
    expect(checkAnnouncement('  \n ')).toMatchObject({ parts: [], error: expect.any(String) })
    expect(checkAnnouncement('x'.repeat(MAX_LENGTH + 1)).error).toBe(
      'An announcement can be up to 5,000 characters. This one has 5,001.',
    )
    // Counted once trimmed
    expect(checkAnnouncement(` ${sentence(MAX_LENGTH)} \n`).error).toBeUndefined()
    expect(checkAnnouncement(' Hello\r\n')).toEqual({ text: 'Hello', parts: ['Hello'] })
  })

  it('summarizes it as its first line, shortened without breaking an emoji', () => {
    expect(summarize('\n Potluck Sunday \nBring a dish.')).toBe('Potluck Sunday')
    expect(summarize('😀'.repeat(100))).toBe(`${'😀'.repeat(79)}…`)
  })
})
