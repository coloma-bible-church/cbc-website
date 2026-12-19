import { cleanup, render, screen, within } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { bulletinPdfPath, parseBulletinPdf } from '@/bulletins/paths'
import { toBulletinSummary, type BulletinSummary } from '@/bulletins/queries'
import { bulletinTitle, sundayValue } from '@/bulletins/sunday'
import { BulletinPage } from '@/components/BulletinPage'
import { BulletinLabel } from '@/components/Bulletins/BulletinLabel'
import { BulletinList, FeaturedBulletin } from '@/components/Bulletins/BulletinList'
import type { Bulletin } from '@/payload-types'

import {
  bulletinPreview,
  PREVIEW_SRC,
  PREVIEW_VERSION,
  previewSrcSet,
} from '../helpers/bulletinPreview'

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  document.head.querySelectorAll('link').forEach((link) => link.remove())
})

// A bulletin's first page, as previewOf gives it: a Letter page on its side, as the church's are
const PREVIEW = bulletinPreview()

// The box's shape and size, from its classes: one landscape shape for picture and icon alike
const shape = (box: Element) =>
  [...box.classList].filter((name) => /^(md:)?(aspect|w|h)-/.test(name)).join(' ')

const bulletin = (day: string, preview: typeof PREVIEW | null = null): BulletinSummary => ({
  id: Number(day.replace(/-/g, '')),
  sunday: day,
  title: bulletinTitle(day),
  url: bulletinPdfPath(day),
  filesize: 245_000,
  preview,
})

describe('a bulletin’s address', () => {
  it('is its Sunday, as a PDF', () => {
    expect(bulletinPdfPath('2026-12-13')).toBe('/bulletins/2026-12-13.pdf')
    expect(parseBulletinPdf('2026-12-13.pdf')).toBe('2026-12-13')
    for (const name of ['2026-12-13', '2026-12-13-bulletin.pdf', 'x.pdf', '2026-13-45.pdf']) {
      expect(parseBulletinPdf(name), name).toBeNull()
    }
  })
})

describe('BulletinPage', () => {
  it('is the picture of the first page, decorative, in a landscape box its link sets the width of', () => {
    const { container } = render(
      createElement(BulletinPage, { preview: PREVIEW, className: 'w-36', sizes: '9rem' }),
    )
    const box = container.querySelector('[data-bulletin-page="preview"]')!
    expect(shape(box)).toBe('aspect-[11/8.5] w-36')
    // A page of another shape fits inside, standing at the box's foot, rather than stretching it
    expect(box.className).toContain('min-h-0')
    expect(box.className).toContain('items-end')
    const img = box.querySelector('img')!
    expect(img.getAttribute('alt')).toBe('')
    expect(container.querySelector('svg')).toBeNull()
  })

  it('is the picture the site drew or a copy Media made of it, as the box needs, loaded as it comes into view', () => {
    const { container } = render(
      createElement(BulletinPage, { preview: PREVIEW, className: 'w-36', sizes: '9rem' }),
    )
    const img = container.querySelector('img')!
    // Its own address in Media, with its version, so browsers keep it: never /_next/image
    expect(img.getAttribute('src')).toBe(PREVIEW_SRC)
    // The 600 copy and the picture, for the browser to pick by the box's width: never the 300,
    // which a 9rem box on a sharp screen would pick, and its text come out gray and soft
    expect(img.getAttribute('srcset')).toBe(previewSrcSet())
    expect(img.getAttribute('srcset')).not.toContain('300w')
    expect(img.getAttribute('sizes')).toBe('9rem')
    // Its real size, so the page keeps its place before it loads
    expect(img.getAttribute('width')).toBe('800')
    expect(img.getAttribute('height')).toBe('618')
    expect(img.getAttribute('loading')).toBe('lazy')
    expect(img.getAttribute('decoding')).toBe('async')
    expect(img.hasAttribute('fetchpriority')).toBe(false)
    // The look: a white sheet with a hairline edge and a shadow that lifts on hover
    expect(img.className).toContain('bg-white')
    expect(img.className).toContain('ring-1')
    expect(img.className).toContain('group-hover:-translate-y-0.5')
  })

  it('loads at once when it’s at the top of the page, the copy the box needs first', () => {
    const { container } = render(
      createElement(BulletinPage, {
        preview: PREVIEW,
        className: 'w-36',
        sizes: '9rem',
        preload: true,
      }),
    )
    const img = container.querySelector('img')!
    expect(img.getAttribute('src')).toBe(PREVIEW_SRC)
    expect(img.hasAttribute('loading')).toBe(false)
    expect(img.getAttribute('fetchpriority')).toBe('high')
    const hint = document.head.querySelector('link[rel="preload"][as="image"]')!
    expect(hint.getAttribute('imagesrcset')).toBe(previewSrcSet())
    expect(hint.getAttribute('imagesizes')).toBe('9rem')
    expect(hint.getAttribute('fetchpriority')).toBe('high')
  })

  it('has a size before it loads: as wide as the box for a Letter page on its side, standing at its foot', () => {
    for (const height of [618, 500]) {
      const { container, unmount } = render(
        createElement(BulletinPage, {
          preview: bulletinPreview(height),
          className: 'w-36',
          sizes: '9rem',
        }),
      )
      const classes = container.querySelector('img')!.className.split(' ')
      expect(classes, String(height)).toEqual(expect.arrayContaining(['w-full', 'h-auto']))
      expect(classes, String(height)).not.toContain('w-auto')
      expect(classes, String(height)).not.toContain('h-full')
      unmount()
    }
  })

  it('has a size before it loads: as tall as the box for a page taller than that, in the middle', () => {
    for (const height of [619, 1035]) {
      const { container, unmount } = render(
        createElement(BulletinPage, {
          preview: bulletinPreview(height),
          className: 'w-36',
          sizes: '9rem',
        }),
      )
      const classes = container.querySelector('img')!.className.split(' ')
      expect(classes, String(height)).toEqual(expect.arrayContaining(['h-full', 'w-auto']))
      expect(classes, String(height)).not.toContain('w-full')
      expect(classes, String(height)).not.toContain('h-auto')
      // Never past the box, either way
      expect(classes).toEqual(expect.arrayContaining(['max-h-full', 'max-w-full']))
      unmount()
    }
  })

  it('comes straight from storage when MEDIA_PUBLIC_URL is set, connecting to it early', () => {
    const base = 'https://stexample.blob.core.windows.net/media'
    vi.stubEnv('MEDIA_PUBLIC_URL', base)
    const { container } = render(
      createElement(BulletinPage, { preview: PREVIEW, className: 'w-36', sizes: '9rem' }),
    )
    const img = container.querySelector('img')!
    expect(img.getAttribute('src')).toBe(`${base}/page.webp${PREVIEW_VERSION}`)
    expect(img.getAttribute('srcset')).toBe(previewSrcSet(618, base))
    expect(document.head.querySelector('link[rel="preconnect"]')?.getAttribute('href')).toBe(
      'https://stexample.blob.core.windows.net',
    )
  })

  it('is the PDF icon until there’s a picture, in the same box', () => {
    const { container } = render(
      createElement(BulletinPage, {
        preview: null,
        className: 'w-36',
        sizes: '9rem',
        iconClassName: 'size-20',
      }),
    )
    expect(container.querySelector('img')).toBeNull()
    expect(shape(container.querySelector('[data-bulletin-page="icon"]')!)).toBe(
      'aspect-[11/8.5] w-36',
    )
    const icon = container.querySelector('[data-bulletin-page="icon"] svg')!
    expect(icon.getAttribute('aria-hidden')).toBe('true')
    // The size given, at every width: the default's lg: size doesn't win from lg up
    expect(icon.getAttribute('class')).toContain('size-20')
    expect(icon.getAttribute('class')).not.toContain('lg:')
  })

  it('draws the icon at the design’s two sizes when given none', () => {
    const { container } = render(
      createElement(BulletinPage, { preview: null, className: 'w-36', sizes: '9rem' }),
    )
    const classes = container.querySelector('svg')!.getAttribute('class')!.split(' ')
    expect(classes).toEqual(
      expect.arrayContaining(['h-[3.35rem]', 'w-[2.68rem]', 'lg:h-[4.0625rem]', 'lg:w-[3.25rem]']),
    )
  })
})

describe('FeaturedBulletin', () => {
  it('shows the first page beside the Sunday, with one link to the PDF for screen readers', () => {
    render(createElement(FeaturedBulletin, { bulletin: bulletin('2026-12-13', PREVIEW) }))
    const region = screen.getByRole('region', { name: 'This week’s bulletin' })
    // The picture opens the PDF too, but isn't announced or tabbed to a second time
    const links = within(region).getAllByRole('link')
    expect(links).toHaveLength(1)
    expect(links[0].textContent).toContain('Open the PDF: Sunday, December 13, 2026 bulletin')
    // Its name as every bulletin's: a time of its Sunday, its month kept with its day
    const name = region.querySelector('p time')!
    expect(name.getAttribute('dateTime')).toBe('2026-12-13')
    expect(name.textContent).toBe('Sunday, December 13, 2026')
    expect(name.querySelector('.whitespace-nowrap')?.textContent).toBe('December 13,')
    expect(links[0].getAttribute('href')).toBe('/bulletins/2026-12-13.pdf')
    const picture = region.querySelector('a[aria-hidden="true"]')!
    expect(picture.getAttribute('href')).toBe('/bulletins/2026-12-13.pdf')
    expect(picture.getAttribute('tabindex')).toBe('-1')
    // Both open it in a new tab, which the button's name says once, without repeating "PDF"
    for (const link of [links[0], picture]) {
      expect(link.getAttribute('target')).toBe('_blank')
      expect(link.getAttribute('rel')).toBe('noopener noreferrer')
    }
    expect(links[0].textContent).toBe(
      'Open the PDF: Sunday, December 13, 2026 bulletin (245 KB) (opens in a new tab)',
    )
    expect(picture.querySelector('img')?.getAttribute('alt')).toBe('')
    // At the top of the page, so not left until it's scrolled to
    expect(picture.querySelector('img')?.hasAttribute('loading')).toBe(false)
    // As wide as its box: w-48, w-52 from md up
    expect(picture.querySelector('img')?.getAttribute('sizes')).toBe(
      '(min-width: 48rem) 13rem, 12rem',
    )
    expect(shape(picture.querySelector('[data-bulletin-page]')!)).toBe(
      'aspect-[11/8.5] w-48 md:w-52',
    )
  })

  it('has a button the size of every other page’s main one', () => {
    render(createElement(FeaturedBulletin, { bulletin: bulletin('2026-12-13') }))
    const button = screen.getByRole('link', { name: /Open the PDF/ })
    expect(button.getAttribute('data-slot')).toBe('button')
    const classes = button.className.split(' ')
    expect(classes).toEqual(expect.arrayContaining(['min-h-8', 'text-button']))
    expect(classes).not.toContain('min-h-11')
  })

  it('has a heading on the site’s scale, and the PDF’s size in a weight the site loads', () => {
    render(createElement(FeaturedBulletin, { bulletin: bulletin('2026-12-13', PREVIEW) }))
    const heading = screen.getByRole('heading', { level: 2, name: 'This week’s bulletin' })
    expect(heading.className).toContain('text-h3')
    // Poppins comes in Thin and SemiBold only, so a lighter weight of it would be Thin. Only the
    // size, as the button's own words say it's a PDF (fileDetails).
    const size = screen.getByText('(245 KB)')
    expect(size.className).toContain('font-sans')
  })

  it('shows the icon until there’s a picture', () => {
    render(createElement(FeaturedBulletin, { bulletin: bulletin('2026-12-13') }))
    const region = screen.getByRole('region', { name: 'This week’s bulletin' })
    expect(region.querySelector('img')).toBeNull()
    expect(region.querySelector('[data-bulletin-page="icon"] svg')).toBeTruthy()
  })
})

describe('BulletinList', () => {
  it('is a grid of first pages, each over its name, one link per PDF named by its Sunday', () => {
    const { container } = render(
      createElement(BulletinList, {
        bulletins: [bulletin('2026-12-06', PREVIEW), bulletin('2026-11-29')],
      }),
    )
    expect(container.querySelector('ul')?.className).toContain('grid')
    const links = screen.getAllByRole('link')
    // Named as everywhere else, the home page, Resources and the admin included
    expect(links.map((link) => link.textContent)).toEqual([
      'Sunday, December 6, 2026 bulletin (PDF, opens in a new tab)',
      'Sunday, November 29, 2026 bulletin (PDF, opens in a new tab)',
    ])
    expect(
      screen.getByRole('link', {
        name: 'Sunday, December 6, 2026 bulletin (PDF, opens in a new tab)',
      }),
    ).toBe(links[0])
    for (const link of links) {
      expect(link.getAttribute('target')).toBe('_blank')
      expect(link.getAttribute('rel')).toBe('noopener noreferrer')
    }
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/bulletins/2026-12-06.pdf',
      '/bulletins/2026-11-29.pdf',
    ])
    expect(links[0].querySelector('time')?.getAttribute('dateTime')).toBe('2026-12-06')
    expect(links.map((link) => link.querySelector('time .whitespace-nowrap')?.textContent)).toEqual(
      ['December 6,', 'November 29,'],
    )
    // A picture for one with a preview, the icon for one without yet, in the same box
    expect(links[0].querySelector('img')?.getAttribute('alt')).toBe('')
    expect(links[0].querySelector('img')?.getAttribute('src')).toBe(PREVIEW_SRC)
    expect(links[0].querySelector('img')?.getAttribute('loading')).toBe('lazy')
    // As wide as a column of the Bulletins page's grid: 2, 3 or 4 of them in its 48rem column
    expect(links[0].querySelector('img')?.getAttribute('sizes')).toBe(
      '(min-width: 64rem) calc((48rem - 4.5rem) / 4), (min-width: 48rem) calc((44rem - 4.5rem) / 4), (min-width: 40rem) calc((38rem - 3rem) / 3), calc((100vw - 3.5rem) / 2)',
    )
    expect(links[1].querySelector('img')).toBeNull()
    const boxes = [...container.querySelectorAll('[data-bulletin-page]')]
    expect(boxes.map(shape)).toEqual(['aspect-[11/8.5] w-full', 'aspect-[11/8.5] w-full'])
    // What the file is, under the link, as a sermon's recording says it ("MP3, 45 min, 40 MB"),
    // for screen readers too
    const details = screen.getAllByText('PDF, 245 KB')
    expect(details).toHaveLength(2)
    expect(details[0].closest('[aria-hidden]')).toBeNull()
    expect(container.textContent).not.toContain('·')
  })

  it('says nothing of a file whose size isn’t known', () => {
    const { container } = render(
      createElement(BulletinList, { bulletins: [{ ...bulletin('2026-12-06'), filesize: null }] }),
    )
    expect(container.querySelector('li p')).toBeNull()
    expect(container.textContent).not.toContain('PDF, 2')
  })
})

describe('BulletinLabel', () => {
  it('is the bulletin’s name, as a time of its Sunday, then “bulletin” for screen readers', () => {
    const { container } = render(
      createElement('a', { href: '/bulletins/2026-12-13.pdf' }, [
        createElement(BulletinLabel, {
          key: 'label',
          bulletin: { title: 'Sunday, December 13, 2026', sunday: '2026-12-13' },
        }),
      ]),
    )
    const link = screen.getByRole('link', { name: 'Sunday, December 13, 2026 bulletin' })
    expect(link.querySelector('time')?.getAttribute('dateTime')).toBe('2026-12-13')
    expect(link.querySelector('time')?.textContent).toBe('Sunday, December 13, 2026')
    expect(container.querySelector('.sr-only')?.textContent).toBe('bulletin')
  })

  it('keeps each month with its day where the name wraps, and breaks only after the weekday or the day', () => {
    for (const [title, sunday, monthDay] of [
      ['Sunday, December 13, 2026', '2026-12-13', 'December 13,'],
      ['Sunday, November 1, 2026', '2026-11-01', 'November 1,'],
      ['Sunday, May 3, 2026', '2026-05-03', 'May 3,'],
    ]) {
      const { container, unmount } = render(
        createElement(BulletinLabel, { bulletin: { title, sunday } }),
      )
      const time = container.querySelector('time')!
      const together = time.querySelectorAll('.whitespace-nowrap')
      expect(together, title).toHaveLength(1)
      expect(together[0].textContent, title).toBe(monthDay)
      // The weekday and the year are outside it, the spaces before and after it with them
      expect(
        [...time.childNodes].map((node) => node.textContent),
        title,
      ).toEqual([
        title.slice(0, title.indexOf(monthDay)),
        monthDay,
        title.slice(title.indexOf(monthDay) + monthDay.length),
      ])
      // The words are as they were, so it reads and is found the same
      expect(time.textContent, title).toBe(title)
      unmount()
    }
  })

  it('shows a name in any other form as it is, still a time of its Sunday', () => {
    const { container } = render(
      createElement(BulletinLabel, {
        bulletin: { title: 'Easter bulletin', sunday: '2026-04-05' },
      }),
    )
    const time = container.querySelector('time')!
    expect(time.getAttribute('dateTime')).toBe('2026-04-05')
    expect(time.innerHTML).toBe('Easter bulletin')
  })
})

describe('toBulletinSummary', () => {
  const doc = (title: string | null | undefined): Bulletin =>
    ({
      id: 7,
      sunday: sundayValue('2026-12-13'),
      title,
      filename: '2026-12-13-bulletin.pdf',
      filesize: 245_000,
      updatedAt: '2026-12-13T15:31:02.000Z',
      createdAt: '2026-12-13T15:31:02.000Z',
    }) as Bulletin

  it('names a bulletin by its title, as the admin does', () => {
    expect(toBulletinSummary(doc('Sunday, December 13, 2026'))).toEqual({
      id: 7,
      sunday: '2026-12-13',
      title: 'Sunday, December 13, 2026',
      url: '/bulletins/2026-12-13.pdf',
      filesize: 245_000,
      preview: null,
    })
  })

  it('names one saved without a title by its Sunday, the same way', () => {
    for (const title of [null, undefined, '']) {
      expect(toBulletinSummary(doc(title)).title, String(title)).toBe('Sunday, December 13, 2026')
    }
  })
})
