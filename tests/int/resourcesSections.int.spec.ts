import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { BulletinsBand } from '@/ResourcesPage/components/BulletinsBand'
import { HymnCard } from '@/ResourcesPage/components/HymnCard'
import { HymnsBand } from '@/ResourcesPage/components/HymnsBand'
import { ResourcesHero } from '@/ResourcesPage/components/ResourcesHero'
import type { ResourcesContent, ResourcesHymn } from '@/ResourcesPage/types'
import { youtubeThumbnailUrl } from '@/hymns/youtube'

import { bulletinPreview, PREVIEW_SRC, previewSrcSet } from '../helpers/bulletinPreview'

afterEach(cleanup)

const picture = { src: '/test.jpg', width: 1200, height: 900 }

const withVideo = (title: string, id: string): ResourcesHymn => ({
  title,
  video: {
    id,
    url: `https://www.youtube.com/watch?v=${id}`,
    thumbnailUrl: youtubeThumbnailUrl(id)!,
  },
})
const three = [
  withVideo('Be Thou My Vision', 'aaaaaaaaaaa'),
  withVideo('How Firm a Foundation', 'bbbbbbbbbbb'),
  { title: 'What a Savior' },
]
const hymns = (list: ResourcesHymn[]): ResourcesContent['hymns'] => ({
  heading: 'New Hymns',
  hymns: list,
})
// A bulletin's first page, as previewOf gives it: a Letter page on its side, as the church's are
const PREVIEW = bulletinPreview()

const bulletins = (
  titles: string[],
  previews: (typeof PREVIEW | null)[] = [],
): ResourcesContent['bulletins'] => ({
  heading: 'Latest Bulletins',
  bulletins: titles.map((title, i) => {
    const sunday = `2026-12-${String(13 - 7 * i).padStart(2, '0')}`
    return { title, sunday, href: `/bulletins/${sunday}.pdf`, preview: previews[i] ?? null }
  }),
})

describe('ResourcesHero', () => {
  it('has the one h1 and no buttons', () => {
    render(
      createElement(ResourcesHero, {
        hero: { heading: 'Resources', photo: { image: picture, alt: '' } },
      }),
    )
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Resources')
    expect(screen.queryAllByRole('button')).toHaveLength(0)
    expect(screen.queryAllByRole('link')).toHaveLength(0)
  })
})

describe('HymnsBand', () => {
  it('has an h2, a play button and a YouTube link for each hymn with a video', () => {
    const { container } = render(createElement(HymnsBand, { content: hymns(three) }))
    expect(container.querySelector('section')?.className).toContain('band-navy')
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('New Hymns')
    expect(screen.getAllByRole('button')).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Play “Be Thou My Vision”' })).toBeTruthy()
    const links = screen.getAllByRole('link', { name: /Watch on YouTube/ })
    expect(links).toHaveLength(2)
    for (const link of links) {
      expect(link.getAttribute('target')).toBe('_blank')
      expect(link.getAttribute('rel')).toContain('noopener')
      // With a space before the note, as every new-tab link has (NewTabNote)
      expect(link.textContent).toBe('Watch on YouTube (opens in a new tab)')
    }
  })

  it('serves thumbnails through the site and loads no player before a click', () => {
    const { container } = render(createElement(HymnsBand, { content: hymns(three) }))
    const images = Array.from(container.querySelectorAll('img'))
    expect(images).toHaveLength(2)
    for (const img of images) {
      const src = new URL(img.getAttribute('src')!, 'http://localhost')
      expect(src.pathname).toBe('/_next/image')
      expect(src.hostname).not.toBe('i.ytimg.com')
    }
    expect(container.querySelector('iframe')).toBeNull()
  })

  it('plays one video from the privacy-enhanced player on a click, and focuses it', () => {
    const { container } = render(createElement(HymnsBand, { content: hymns(three) }))
    fireEvent.click(screen.getByRole('button', { name: 'Play “Be Thou My Vision”' }))
    const frames = container.querySelectorAll('iframe')
    expect(frames).toHaveLength(1)
    expect(frames[0].getAttribute('src')).toMatch(
      /^https:\/\/www\.youtube-nocookie\.com\/embed\/aaaaaaaaaaa/,
    )
    expect(frames[0].getAttribute('title')).toBe('Be Thou My Vision (YouTube video)')
    expect(document.activeElement).toBe(frames[0])
  })

  it('shows a hymn without a video as plain text', () => {
    const { container } = render(createElement(HymnCard, { hymn: { title: 'What a Savior' } }))
    expect(within(container).getByText('What a Savior')).toBeTruthy()
    expect(screen.queryAllByRole('button')).toHaveLength(0)
    expect(screen.queryAllByRole('link')).toHaveLength(0)
  })

  it('falls back to the title panel, keeping the link, if the thumbnail fails', () => {
    const { container } = render(createElement(HymnCard, { hymn: three[0] }))
    act(() => {
      fireEvent.error(container.querySelector('img')!)
    })
    expect(screen.queryAllByRole('button')).toHaveLength(0)
    expect(screen.getByText('Be Thou My Vision')).toBeTruthy()
    expect(screen.getByRole('link', { name: /Watch on YouTube/ })).toBeTruthy()
  })

  it('says so when there are no hymns', () => {
    render(createElement(HymnsBand, { content: hymns([]) }))
    expect(screen.getByRole('heading', { level: 2 })).toBeTruthy()
    // Balanced, as on Home, so a phone never leaves one word alone on the last line
    expect(screen.getByText('New hymns will be listed here.').className.split(' ')).toContain(
      'text-balance',
    )
  })

  it.each([1, 2, 3])('has exactly %i cards for that many hymns, centered', (n) => {
    const { container } = render(createElement(HymnsBand, { content: hymns(three.slice(0, n)) }))
    const row = container.querySelector('.justify-center')!
    expect(row.children).toHaveLength(n)
  })
})

describe('BulletinsBand', () => {
  it('has an h2, a link to each PDF in order, and the View All Bulletins button', () => {
    const { container } = render(
      createElement(BulletinsBand, {
        content: bulletins(['Sunday, December 13, 2026', 'Sunday, December 6, 2026']),
      }),
    )
    expect(container.querySelector('section')?.className).toContain('band-accent')
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Latest Bulletins')
    const items = screen.getAllByRole('link', { name: /bulletin \(PDF, opens in a new tab\)/ })
    expect(items.map((a) => a.getAttribute('href'))).toEqual([
      '/bulletins/2026-12-13.pdf',
      '/bulletins/2026-12-06.pdf',
    ])
    // Named as everywhere else, by the label the Bulletins page and the home page use
    expect(items.map((a) => a.textContent)).toEqual([
      'Sunday, December 13, 2026 bulletin (PDF, opens in a new tab)',
      'Sunday, December 6, 2026 bulletin (PDF, opens in a new tab)',
    ])
    expect(items[0].querySelector('.sr-only')?.textContent).toBe('bulletin')
    // Every one opens in a new tab
    for (const a of items) {
      expect(a.getAttribute('target')).toBe('_blank')
      expect(a.getAttribute('rel')).toBe('noopener noreferrer')
    }
    // Each name a time of its Sunday, as on the home page and the Bulletins page
    expect(items.map((a) => a.querySelector('time[datetime]')?.getAttribute('datetime'))).toEqual([
      '2026-12-13',
      '2026-12-06',
    ])
    // The frames' verb, as the home page's View All Sermons
    expect(screen.getByRole('link', { name: 'View All Bulletins' }).getAttribute('href')).toBe(
      '/bulletins',
    )
    expect(screen.queryByRole('link', { name: 'See All Bulletins' })).toBeNull()
  })

  it('shows each bulletin’s first page, or the icon for one without a preview yet', () => {
    const { container } = render(
      createElement(BulletinsBand, {
        content: bulletins(['Sunday, December 13, 2026', 'Sunday, December 6, 2026'], [PREVIEW]),
      }),
    )
    const [withPreview, withIcon] = screen.getAllByRole('link', {
      name: /bulletin \(PDF, opens in a new tab\)/,
    })
    // Named by the Sunday alone: the picture is decorative
    expect(withPreview.textContent).toBe(
      'Sunday, December 13, 2026 bulletin (PDF, opens in a new tab)',
    )
    expect(withPreview.querySelector('img')?.getAttribute('alt')).toBe('')
    // As the site drew it or a copy Media made, as the box needs, never resized on the server;
    // loaded when scrolled to
    const img = withPreview.querySelector('img')
    expect(img?.getAttribute('src')).toBe(PREVIEW_SRC)
    expect(img?.getAttribute('srcset')).toBe(previewSrcSet())
    // As wide as its box: w-36
    expect(img?.getAttribute('sizes')).toBe('9rem')
    expect(withPreview.querySelector('img')?.getAttribute('loading')).toBe('lazy')
    expect(withPreview.querySelector('svg')).toBeNull()
    expect(withIcon.querySelector('img')).toBeNull()
    expect(withIcon.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    // The same landscape box for both, so the Sundays under them line up
    const boxes = [...container.querySelectorAll('[data-bulletin-page]')]
    expect(boxes.map((box) => box.getAttribute('data-bulletin-page'))).toEqual(['preview', 'icon'])
    for (const box of boxes) {
      expect(box.className).toContain('aspect-[11/8.5]')
      expect(box.className).toContain('w-36')
    }
  })

  it('keeps that box with no pictures yet, so the band doesn’t change height when one comes', () => {
    const { container } = render(
      createElement(BulletinsBand, {
        content: bulletins(['Sunday, December 13, 2026', 'Sunday, December 6, 2026']),
      }),
    )
    const boxes = [...container.querySelectorAll('[data-bulletin-page="icon"]')]
    expect(boxes).toHaveLength(2)
    for (const box of boxes) {
      expect(box.className).toContain('aspect-[11/8.5]')
      expect(box.className).toContain('w-36')
    }
  })

  it('has the quiet line and the button with none', () => {
    render(createElement(BulletinsBand, { content: bulletins([]) }))
    expect(
      screen
        .getByText('The newest bulletin will be here after Sunday morning.')
        .className.split(' '),
    ).toContain('text-balance')
    expect(screen.getAllByRole('link')).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'View All Bulletins' })).toBeTruthy()
  })
})
