import { type Dirent, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { cleanup, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { isOnSite } from '@/components/Link'
import { NEW_TAB, NewTabLink, NewTabNote } from '@/components/NewTabLink'
import { PastLastPage } from '@/components/PastLastPage'
import RichText from '@/components/RichText'
import { HymnCard } from '@/ResourcesPage/components/HymnCard'
import { EMPTY } from '@/utilities/emptyStates'
import { fileDetails } from '@/utilities/fileDetails'

afterEach(cleanup)

const SRC = path.resolve(process.cwd(), 'src')

/** Every .ts and .tsx file under src, by its path from src, with what it says */
const sources = (): [string, string][] =>
  (readdirSync(SRC, { recursive: true, withFileTypes: true }) as Dirent[])
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
    .map((entry): [string, string] => {
      const file = path.join(entry.parentPath, entry.name)
      return [path.relative(SRC, file).replaceAll('\\', '/'), readFileSync(file, 'utf8')]
    })
    .filter(([file]) => file !== 'payload-types.ts' && !file.startsWith('migrations/'))

describe('a link that opens in a new tab', () => {
  it('carries NEW_TAB and ends its words with the note, after one space', () => {
    render(createElement(NewTabLink, { className: 'c', href: 'https://example.org/x' }, 'Watch'))
    const link = screen.getByRole('link', { name: 'Watch (opens in a new tab)' })
    expect(link.getAttribute('target')).toBe(NEW_TAB.target)
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')
    expect(link.getAttribute('class')).toBe('c')
    // The space is outside the hidden words, so the name keeps it however it's worked out
    expect(link.querySelector('.sr-only')?.textContent).toBe('(opens in a new tab)')
    expect(link.textContent).toBe('Watch (opens in a new tab)')
  })

  it('says what it opens, when asked', () => {
    render(
      createElement('a', { href: '/x.pdf' }, 'Read it', createElement(NewTabNote, { what: 'PDF' })),
    )
    expect(screen.getByRole('link').textContent).toBe('Read it (PDF, opens in a new tab)')
  })

  // DashboardShortcuts (the admin's "View the site") and the admin's possible-duplicates list
  // are the admin's own, outside the site's pages
  it('is written one way on the site’s pages: through NewTabLink, or NEW_TAB and NewTabNote', () => {
    const ADMIN = [
      'components/DashboardShortcuts/index.tsx',
      'collections/Sermons/PossibleDuplicates.tsx',
    ]
    const handWritten = sources()
      .filter(([file]) => file !== 'components/NewTabLink/index.tsx' && !ADMIN.includes(file))
      .filter(([, text]) => /_blank|opens in a new tab\)/.test(text))
      .map(([file]) => file)
    expect(handWritten).toEqual([])
  })

  it('says so on a hymn’s Watch on YouTube, with the space the note had lost', () => {
    render(
      createElement(HymnCard, {
        hymn: {
          title: 'Be Thou My Vision',
          video: {
            id: 'abc',
            url: 'https://www.youtube.com/watch?v=abc',
            thumbnailUrl: 'https://i.ytimg.com/vi/abc/hqdefault.jpg',
          },
        },
      }),
    )
    expect(screen.getByRole('link').textContent).toBe('Watch on YouTube (opens in a new tab)')
  })
})

describe('a link in rich text', () => {
  const words = (text: string) => ({
    type: 'text',
    version: 1,
    text,
    format: 0,
    detail: 0,
    mode: 'normal',
    style: '',
  })
  const element = (type: string, children: unknown[], extra: object = {}) => ({
    type,
    version: 1,
    children,
    direction: 'ltr',
    format: '',
    indent: 0,
    ...extra,
  })
  const text = (
    type: 'link' | 'autolink',
    newTab: boolean,
    fields: object = { linkType: 'custom', url: 'https://example.org/form' },
  ) => ({
    root: element('root', [
      element('paragraph', [
        element(type, [words('the form')], { version: 3, fields: { ...fields, newTab } }),
      ]),
    ]),
  })
  const renderText = (data: ReturnType<typeof text>) =>
    render(
      createElement(RichText, {
        data: data as unknown as React.ComponentProps<typeof RichText>['data'],
      }),
    )

  it('that an editor set to open in a new tab says so, as every other one does', () => {
    for (const type of ['link', 'autolink'] as const) {
      renderText(text(type, true))
      const link = screen.getByRole('link', { name: 'the form (opens in a new tab)' })
      expect(link.getAttribute('href'), type).toBe('https://example.org/form')
      expect(link.getAttribute('target'), type).toBe('_blank')
      expect(link.getAttribute('rel'), type).toBe('noopener noreferrer')
      cleanup()
    }
  })

  it('opens in the same tab otherwise, saying nothing more', () => {
    renderText(text('link', false))
    const link = screen.getByRole('link', { name: 'the form' })
    expect(link.getAttribute('href')).toBe('https://example.org/form')
    expect(link.hasAttribute('target')).toBe(false)
    expect(link.hasAttribute('rel')).toBe(false)
  })

  // The note is all a new tab adds: the address is Payload's, in a new tab or not
  it('keeps the address Payload gives it, even when it has none', () => {
    const cases = [
      // An autolink without an address has no href, not an empty one
      { type: 'autolink', fields: { linkType: 'custom' }, href: null },
      { type: 'link', fields: { linkType: 'custom' }, href: '' },
      // An old link to a document, from before links were only addresses
      { type: 'link', fields: { linkType: 'internal', doc: { relationTo: 'pages' } }, href: '#' },
    ] as const
    for (const { type, fields, href } of cases) {
      for (const newTab of [false, true]) {
        const { container } = renderText(text(type, newTab, fields))
        const link = container.querySelector('a')
        expect(link?.getAttribute('href'), `${type} ${fields.linkType} ${newTab}`).toBe(href)
        expect(link?.textContent).toBe(newTab ? 'the form (opens in a new tab)' : 'the form')
        cleanup()
      }
    }
  })
})

describe('isOnSite', () => {
  it('is true for this site’s pages and a part of this one, which go through Link', () => {
    for (const href of ['/', '/about#services', '/events/2026/12', '#beliefs']) {
      expect(isOnSite(href), href).toBe(true)
    }
  })

  it('is false for any other address', () => {
    for (const href of [
      'https://calendar.google.com/calendar/r?cid=x',
      'webcal://calendar.google.com/x.ics',
      'mailto:office@example.org',
      'tel:+12695550100',
      '//example.org/give',
    ]) {
      expect(isOnSite(href), href).toBe(false)
    }
  })
})

describe('fileDetails', () => {
  it('writes a file’s type, length and size one way, with commas', () => {
    expect(fileDetails({ type: 'PDF', bytes: 338_000 })).toBe('PDF, 338 KB')
    expect(fileDetails({ type: 'MP3', seconds: 43 * 60, bytes: 29_000_000 })).toBe(
      'MP3, 43 min, 29 MB',
    )
  })

  it('leaves out what isn’t known, or asked for', () => {
    expect(fileDetails({ bytes: 374_000 })).toBe('374 KB')
    expect(fileDetails({ type: 'M4A', seconds: null, bytes: null })).toBe('M4A')
    expect(fileDetails({})).toBeUndefined()
  })
})

describe('an empty list', () => {
  it('has one sentence for each kind of thing', () => {
    expect(EMPTY).toEqual({
      sermons: 'No sermons yet.',
      series: 'No series yet.',
      speakers: 'No speakers yet.',
      bulletins: 'The newest bulletin will be here after Sunday morning.',
      hymns: 'New hymns will be listed here.',
    })
  })

  // So a page can't say it its own way again: each is written only in emptyStates.ts
  it('says it from EMPTY on every page, not in words of its own', () => {
    const elsewhere = sources()
      .filter(([file]) => file !== 'utilities/emptyStates.ts')
      .flatMap(([file, text]) =>
        Object.values(EMPTY)
          .filter((sentence) => text.includes(sentence))
          .map((sentence) => `${file}: ${sentence}`),
      )
    expect(elsewhere).toEqual([])
  })
})

describe('a page past the end of a list', () => {
  it('says there are no more, and links back to the first page', () => {
    render(createElement(PastLastPage, { firstPage: '/bulletins', lastPage: 4, noun: 'bulletins' }))
    const link = screen.getByRole('link', { name: 'Back to the first page' })
    expect(link.getAttribute('href')).toBe('/bulletins')
    expect(link.parentElement?.textContent).toBe(
      'There are no more bulletins after page 4. Back to the first page',
    )
  })

  it('is said by PastLastPage alone', () => {
    const own = sources()
      .filter(([file]) => file !== 'components/PastLastPage/index.tsx')
      .filter(
        ([, text]) =>
          /There are no more \S+ after page/.test(text) || text.includes('Back to the first page'),
      )
      .map(([file]) => file)
    expect(own).toEqual([])
  })
})
