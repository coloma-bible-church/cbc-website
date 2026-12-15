import { cleanup, render, screen, within } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { bulletinPdfPath, parseBulletinPdf } from '@/bulletins/paths'
import type { BulletinSummary } from '@/bulletins/queries'
import { bulletinDate } from '@/bulletins/sunday'
import { BulletinPage } from '@/components/BulletinPage'
import { BulletinList, FeaturedBulletin } from '@/components/Bulletins/BulletinList'

afterEach(cleanup)

// A bulletin's first page, as Media serves it: portrait, as a US Letter page is
const PREVIEW = { url: '/api/media/file/page.webp?2026-12-13', width: 800, height: 1035 }

const bulletin = (day: string, preview: typeof PREVIEW | null = null): BulletinSummary => ({
  id: Number(day.replace(/-/g, '')),
  sunday: day,
  title: `Sunday, ${bulletinDate(day)}`,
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
  it('is the picture of the first page, decorative, in a box its link can size', () => {
    const { container } = render(
      createElement(BulletinPage, { preview: PREVIEW, className: 'h-40 w-36', sizes: '9rem' }),
    )
    const box = container.querySelector('[data-bulletin-page="preview"]')!
    expect(box.className).toContain('h-40 w-36')
    const img = box.querySelector('img')!
    expect(img.getAttribute('alt')).toBe('')
    expect(img.getAttribute('sizes')).toBe('9rem')
    expect(img.getAttribute('src')).toContain(encodeURIComponent(PREVIEW.url))
    expect(container.querySelector('svg')).toBeNull()
  })

  it('is the PDF icon until there’s a picture', () => {
    const { container } = render(
      createElement(BulletinPage, { preview: null, iconClassName: 'size-20', sizes: '9rem' }),
    )
    expect(container.querySelector('img')).toBeNull()
    const icon = container.querySelector('[data-bulletin-page="icon"] svg')!
    expect(icon.getAttribute('aria-hidden')).toBe('true')
    expect(icon.getAttribute('class')).toContain('size-20')
  })
})

describe('FeaturedBulletin', () => {
  it('shows the first page beside the Sunday, with one link to the PDF for screen readers', () => {
    render(createElement(FeaturedBulletin, { bulletin: bulletin('2026-12-13', PREVIEW) }))
    const region = screen.getByRole('region', { name: 'This week’s bulletin' })
    // The picture opens the PDF too, but isn't announced or tabbed to a second time
    const links = within(region).getAllByRole('link')
    expect(links).toHaveLength(1)
    expect(links[0].textContent).toContain('Open the PDF for Sunday, December 13, 2026')
    expect(links[0].getAttribute('href')).toBe('/bulletins/2026-12-13.pdf')
    const picture = region.querySelector('a[aria-hidden="true"]')!
    expect(picture.getAttribute('href')).toBe('/bulletins/2026-12-13.pdf')
    expect(picture.getAttribute('tabindex')).toBe('-1')
    expect(picture.querySelector('img')?.getAttribute('alt')).toBe('')
  })

  it('shows the icon until there’s a picture', () => {
    render(createElement(FeaturedBulletin, { bulletin: bulletin('2026-12-13') }))
    const region = screen.getByRole('region', { name: 'This week’s bulletin' })
    expect(region.querySelector('img')).toBeNull()
    expect(region.querySelector('[data-bulletin-page="icon"] svg')).toBeTruthy()
  })
})

describe('BulletinList', () => {
  it('is a grid of first pages, each over its date, one link per PDF named by its Sunday', () => {
    const { container } = render(
      createElement(BulletinList, {
        bulletins: [bulletin('2026-12-06', PREVIEW), bulletin('2026-11-29')],
      }),
    )
    expect(container.querySelector('ul')?.className).toContain('grid')
    const links = screen.getAllByRole('link')
    expect(links.map((link) => link.textContent)).toEqual([
      'December 6, 2026 bulletin (PDF)',
      'November 29, 2026 bulletin (PDF)',
    ])
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/bulletins/2026-12-06.pdf',
      '/bulletins/2026-11-29.pdf',
    ])
    expect(links[0].querySelector('time')?.getAttribute('dateTime')).toBe('2026-12-06')
    // A picture for one with a preview, the icon for one without yet, in the same box
    expect(links[0].querySelector('img')?.getAttribute('alt')).toBe('')
    expect(links[1].querySelector('img')).toBeNull()
    const boxes = [...container.querySelectorAll('[data-bulletin-page]')]
    expect(boxes.map((box) => box.className.includes('h-44'))).toEqual([true, true])
    // The size, beside the link
    expect(screen.getAllByText('245 KB')).toHaveLength(2)
  })
})
