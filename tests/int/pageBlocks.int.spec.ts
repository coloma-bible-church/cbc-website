import { cleanup, render, screen, within } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { RenderBlocks } from '@/blocks/RenderBlocks'
import { Text } from '@/blocks/Text/config'
import { validateLinks } from '@/fields/defaultLexical'
import { LINK_ERROR } from '@/fields/siteLink'
import type { Media, Page } from '@/payload-types'

// Rich text loads the admin UI's stylesheets, which Node can't import: this stands in for it
vi.mock('@/components/RichText', () => ({
  default: ({ className }: { className?: string }) =>
    createElement('div', { className, 'data-testid': 'rich-text' }),
}))

afterEach(cleanup)

const photo = (id: number, alt = ''): Media =>
  ({
    id,
    alt,
    url: `/api/media/file/photo-${id}.jpg`,
    filename: `photo-${id}.jpg`,
    mimeType: 'image/jpeg',
    width: 1200,
    height: 600,
    focalX: 50,
    focalY: 30,
    updatedAt: '2026-12-01T00:00:00.000Z',
    createdAt: '2026-12-01T00:00:00.000Z',
  }) as Media

type Block = Page['layout'][number]

const draw = (blocks: Block[], title = 'Missions') =>
  render(createElement(RenderBlocks, { blocks, title }))

const heading: Block = { id: 'h', blockType: 'pageHeading', size: 'short' }

describe('a page’s heading', () => {
  it('is the page’s title, as its one h1, unless it has its own', () => {
    draw([heading])
    expect(screen.getByRole('heading', { level: 1, name: 'Missions' })).toBeTruthy()
    cleanup()
    draw([{ ...heading, heading: 'Where We Serve', intro: 'Around the world.' }])
    expect(screen.getByRole('heading', { level: 1, name: 'Where We Serve' })).toBeTruthy()
    expect(screen.getByText('Around the world.')).toBeTruthy()
  })

  it('lies under the header, over its photo or plain navy, short or tall', () => {
    const { container } = draw([{ ...heading, photo: photo(1, 'Children at camp'), size: 'tall' }])
    const hero = container.querySelector('section')!
    expect(hero.hasAttribute('data-header-overlay')).toBe(true)
    expect(hero.className).toContain('min-h-hero')
    // The photo is decoration, whatever its alt text in Media: the heading says what the page is
    expect(hero.querySelector('img')?.getAttribute('alt')).toBe('')
    expect(hero.querySelector('.mix-blend-multiply')).toBeTruthy()
    cleanup()
    const plain = draw([heading]).container.querySelector('section')!
    expect(plain.querySelector('img')).toBeNull()
    expect(plain.className).toContain('min-h-0')
    // Navy multiplied into navy would be darker than the design's
    expect(plain.querySelector('.mix-blend-multiply')).toBeNull()
  })
})

describe('a band', () => {
  it('with a big word, is the About page’s WHY band: the word is its h2', () => {
    draw([
      heading,
      { id: 'b', blockType: 'band', color: 'navy', label: 'Why', text: 'One.\n\nTwo.' },
    ])
    const band = screen.getByRole('region', { name: 'Why' })
    expect(band.getAttribute('data-band')).toBe('navy')
    expect(
      within(band)
        .getAllByRole('paragraph')
        .map((p) => p.textContent),
    ).toEqual(['One.', 'Two.'])
  })

  it('without one, has its heading as its h2, and bold words on orange', () => {
    draw([
      heading,
      { id: 'b', blockType: 'band', color: 'accent', heading: 'Who We Send', text: 'Families.' },
    ])
    const band = screen.getByRole('region', { name: 'Who We Send' })
    expect(band.getAttribute('data-band')).toBe('accent')
    expect(within(band).getByText('Families.').parentElement?.className).toContain('font-bold')
  })
})

describe('a photo and text', () => {
  it('puts the photo, with its alt text, beside the heading, the words and a button', () => {
    draw([
      heading,
      {
        id: 'p',
        blockType: 'photoAndText',
        photo: photo(2, 'A school in Kenya'),
        photoSide: 'right',
        heading: 'Kenya',
        text: 'One.\n\nTwo.',
        buttons: [{ label: 'Give', url: '/give' }],
      },
    ])
    const section = screen.getByRole('region', { name: 'Kenya' })
    expect(within(section).getByRole('img', { name: 'A school in Kenya' })).toBeTruthy()
    expect(within(section).getByRole('link', { name: 'Give' }).getAttribute('href')).toBe('/give')
  })

  it('leaves out a half-written button', () => {
    draw([
      heading,
      {
        id: 'p',
        blockType: 'photoAndText',
        photo: photo(2),
        photoSide: 'left',
        heading: 'Kenya',
        text: 'Words.',
        buttons: [{ label: 'Give', url: ' ' }],
      },
    ])
    expect(screen.queryByRole('link')).toBeNull()
  })
})

describe('photo rows', () => {
  it('are the About page’s service rows, with their own big word and lines', () => {
    draw([
      heading,
      {
        id: 'r',
        blockType: 'photoRows',
        heading: 'Missionaries',
        rows: [
          {
            heading: 'The Smiths',
            detail: 'Kenya',
            lines: [{ text: 'They teach.' }],
            photo: photo(3),
          },
          // Its photo was taken out of Media
          { heading: 'The Lees', lines: [{ text: 'A' }, { text: 'B' }], photo: 5 },
        ],
      },
    ])
    const rows = screen.getByRole('region', { name: 'Missionaries' })
    const [smiths, lees] = within(rows)
      .getAllByRole('listitem')
      .filter((li) => li.querySelector('h3'))
    expect(within(smiths).getByText('Kenya')).toBeTruthy()
    expect(within(smiths).getByText('They teach.').tagName).toBe('P')
    expect(
      within(lees)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['A', 'B'])
    expect(lees.querySelector('img')).toBeNull()
  })

  it('shrink a big word too long to fit across a phone, and only such a word', () => {
    const rows = (word: string): Block => ({
      id: word,
      blockType: 'photoRows',
      heading: word,
      rows: [{ heading: 'The Smiths', photo: photo(3) }],
    })
    draw([heading, rows('Missionaries'), rows('Services')])
    const size = (name: string) =>
      screen.getByRole('heading', { level: 2, name }).style.getPropertyValue('font-size')
    expect(size('Missionaries')).toMatch(
      /^min\(var\(--text-display\), calc\(\(100vw - 6\.25rem\) \/ 7\.80\)\)$/,
    )
    expect(size('Services')).toBe('')
  })

  it('need no big word, and then have h2 headings, so none is skipped', () => {
    draw([
      heading,
      { id: 'r', blockType: 'photoRows', rows: [{ heading: 'The Smiths', photo: photo(3) }] },
    ])
    expect(screen.queryAllByRole('heading', { level: 3 })).toEqual([])
    expect(screen.getByRole('heading', { level: 2, name: 'The Smiths' })).toBeTruthy()
  })
})

describe('the other sections', () => {
  it('draw questions that open, an invitation and rich text, each with its own ids', () => {
    const { container } = draw([
      heading,
      {
        id: 'q1',
        blockType: 'questions',
        heading: 'Questions',
        items: [{ title: 'How can I help?', text: 'Pray.\n\nGive.' }],
      },
      {
        id: 'i1',
        blockType: 'invitation',
        heading: 'Join Us',
        button: { label: 'Plan a Visit', url: '/about#services' },
      },
      {
        id: 'i2',
        blockType: 'invitation',
        heading: 'Give',
        button: { label: 'Give Online', url: 'https://example.org/give' },
      },
      { id: 't', blockType: 'text', text: { root: {} } as never },
    ])
    const questions = screen.getByRole('region', { name: 'Questions' })
    expect(within(questions).getByText('How can I help?').closest('summary')).toBeTruthy()
    expect(
      within(questions)
        .getAllByRole('paragraph')
        .map((p) => p.textContent),
    ).toEqual(['Pray.', 'Give.'])
    expect(screen.getByRole('link', { name: 'Plan a Visit' }).getAttribute('href')).toBe(
      '/about#services',
    )
    expect(screen.getByRole('region', { name: 'Give' })).toBeTruthy()
    expect(screen.getByTestId('rich-text').className).toContain('text-body')
    const ids = [...container.querySelectorAll('[id]')].map((element) => element.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('every section’s words', () => {
  it('have curly quotes, as the site shows words everywhere, and addresses stay as typed', () => {
    const { container } = draw(
      [
        { ...heading, intro: `We're "sent."` },
        { id: 'b1', blockType: 'band', color: 'navy', label: "God's", text: "It's his.\n\nAll." },
        { id: 'b2', blockType: 'band', color: 'accent', heading: "Who We're Sending", text: 'x' },
        {
          id: 'p',
          blockType: 'photoAndText',
          photo: photo(2),
          photoSide: 'right',
          heading: "Kenya's Schools",
          text: "Write to o'brien@example.com or see https://example.com/kenya's.",
          buttons: [{ label: "Give to Kenya's Schools", url: '/give' }],
        },
        {
          id: 'r',
          blockType: 'photoRows',
          heading: "Who's Sent",
          rows: [
            {
              heading: "The Smiths' Family",
              detail: "Kenya, '26",
              lines: [{ text: '"Go."' }],
              photo: photo(3),
            },
          ],
        },
        {
          id: 'q',
          blockType: 'questions',
          heading: "What's Next?",
          items: [{ title: "Who's going?", text: "We're going." }],
        },
        {
          id: 'i',
          blockType: 'invitation',
          heading: "Let's Go",
          button: { label: "Let's Go", url: '/about' },
        },
      ],
      "Missions' Page",
    )
    const text = container.textContent ?? ''
    expect(text.replace(/o'brien@example\.com|https:\/\/example\.com\/kenya's/g, '')).not.toMatch(
      /['"]/,
    )
    expect(screen.getByRole('heading', { level: 1, name: 'Missions’ Page' })).toBeTruthy()
    for (const name of [
      'God’s',
      'Who We’re Sending',
      'Kenya’s Schools',
      'Who’s Sent',
      'What’s Next?',
    ]) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeTruthy()
    }
    expect(screen.getByRole('heading', { level: 3, name: 'The Smiths’ Family' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Let’s Go' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Give to Kenya’s Schools' })).toBeTruthy()
    for (const words of [
      'We’re “sent.”',
      'It’s his.',
      'Kenya, ’26',
      '“Go.”',
      'Who’s going?',
      'We’re going.',
      "Write to o'brien@example.com or see https://example.com/kenya's.",
    ]) {
      expect(screen.getByText(words)).toBeTruthy()
    }
  })
})

describe('a Text section’s links', () => {
  // Rich text as the editor saves it, cut down to what the check reads
  const words = (text: string) => ({ type: 'text', text })
  const link = (url: string, text: string) => ({
    type: 'link',
    fields: { linkType: 'custom', url },
    children: [words(text)],
  })
  const root = (...children: object[]) => ({ root: { type: 'root', children } })
  // Payload's own check, which runs once every link is one a button could be
  const editor = { validate: vi.fn(async () => true as const) }
  const check = (value: object) =>
    validateLinks(value, { editor, required: true } as unknown as Parameters<
      typeof validateLinks
    >[1])

  it('are checked as the section is published', () => {
    const [field] = Text.fields
    expect('validate' in field ? field.validate : undefined).toBe(validateLinks)
  })

  it('are named by their words when they go nowhere a button could, even in a list', async () => {
    const list = {
      type: 'list',
      children: [
        { type: 'listitem', children: [words('Write to '), link('office', 'the office')] },
      ],
    }
    expect(await check(root({ type: 'paragraph', children: [words('Hello.')] }, list))).toBe(
      `The link on the words “the office” goes to “office”. ${LINK_ERROR}`,
    )
    // A whole sentence made a link is cut short
    const sentence = 'Read about the missionaries the church supports around the world'
    expect(await check(root(link('missions', sentence)))).toBe(
      `The link on the words “Read about the missionaries the church…” goes to “missions”. ${LINK_ERROR}`,
    )
    expect(editor.validate).not.toHaveBeenCalled()
  })

  it('leave the rest to Payload when each goes where a button could', async () => {
    const value = root({ type: 'paragraph', children: [link('/about', 'About')] })
    expect(await check(value)).toBe(true)
    expect(editor.validate).toHaveBeenCalledWith(value, expect.objectContaining({ required: true }))
  })
})
