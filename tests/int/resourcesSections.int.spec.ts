import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { BulletinsBand } from '@/ResourcesPage/components/BulletinsBand'
import { HymnCard } from '@/ResourcesPage/components/HymnCard'
import { HymnsBand } from '@/ResourcesPage/components/HymnsBand'
import { ResourcesHero } from '@/ResourcesPage/components/ResourcesHero'
import type { ResourcesContent, ResourcesHymn } from '@/ResourcesPage/types'
import { youtubeThumbnailUrl } from '@/ResourcesPage/youtube'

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
const bulletins = (titles: string[]): ResourcesContent['bulletins'] => ({
  heading: 'Latest Bulletins',
  bulletins: titles.map((title, i) => ({ title, href: `/api/bulletins/file/b${i}.pdf` })),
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
      expect(link.textContent).toContain('(opens in a new tab)')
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
    expect(screen.getByText('New hymns will be listed here.')).toBeTruthy()
  })

  it.each([1, 2, 3])('has exactly %i cards for that many hymns, centered', (n) => {
    const { container } = render(createElement(HymnsBand, { content: hymns(three.slice(0, n)) }))
    const row = container.querySelector('.justify-center')!
    expect(row.children).toHaveLength(n)
  })
})

describe('BulletinsBand', () => {
  it('has an h2, a link to each PDF in order, and the See All Bulletins button', () => {
    const { container } = render(
      createElement(BulletinsBand, {
        content: bulletins(['Sunday, December 13, 2026', 'Sunday, December 6, 2026']),
      }),
    )
    expect(container.querySelector('section')?.className).toContain('band-accent')
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Latest Bulletins')
    const items = screen.getAllByRole('link', { name: /bulletin \(PDF\)/ })
    expect(items.map((a) => a.getAttribute('href'))).toEqual([
      '/api/bulletins/file/b0.pdf',
      '/api/bulletins/file/b1.pdf',
    ])
    expect(items[0].textContent).toContain('Sunday, December 13, 2026')
    expect(screen.getByRole('link', { name: 'See All Bulletins' }).getAttribute('href')).toBe(
      '/bulletins',
    )
  })

  it('has the quiet line and the button with none', () => {
    render(createElement(BulletinsBand, { content: bulletins([]) }))
    expect(screen.getByText('The newest bulletin will be here after Sunday morning.')).toBeTruthy()
    expect(screen.getAllByRole('link')).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'See All Bulletins' })).toBeTruthy()
  })
})
