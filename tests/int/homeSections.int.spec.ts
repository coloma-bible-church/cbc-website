import { cleanup, render, screen, within } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { BottomPanels } from '@/HomePage/components/BottomPanels'
import { CommunityBand } from '@/HomePage/components/CommunityBand'
import { HomeHero } from '@/HomePage/components/HomeHero'
import { HymnsPanel } from '@/HomePage/components/HymnsPanel'
import { MissionBand } from '@/HomePage/components/MissionBand'
import { PhotoStrip } from '@/HomePage/components/PhotoStrip'
import { ServiceTimes } from '@/HomePage/components/ServiceTimes'
import { WhatToExpect } from '@/HomePage/components/WhatToExpect'
import type { HomeContent } from '@/HomePage/types'
import type { Photo } from '@/utilities/mediaPhoto'

import { bulletinPreview, PREVIEW_SRC, previewSrcSet } from '../helpers/bulletinPreview'

// jsdom has no ResizeObserver, which the photo strip's scrolling row watches its size with
class NoResizeObserver {
  observe() {}
  disconnect() {}
}
beforeEach(() => vi.stubGlobal('ResizeObserver', NoResizeObserver))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const picture = { src: '/test.jpg', width: 1200, height: 900 }
const photo = (alt = 'A photo'): Photo => ({ image: picture, alt })

// A bulletin's first page, as previewOf gives it
const PREVIEW = bulletinPreview(1035)

const NBSP = '\u00a0'

// As getHomeContent gives them (toServiceTime): the About page's services, timed by the calendar
const times = [
  { title: 'Sunday School', when: `Sun${NBSP}9:45${NBSP}am` },
  { title: 'Morning Worship', when: `Sun${NBSP}11:00${NBSP}am` },
]

const hero: HomeContent['hero'] = {
  heading: 'For the Glory of God',
  photo: photo(''),
  buttons: [
    { label: 'Plan a Visit', href: '/about#services' },
    { label: 'Learn More', href: '/about' },
  ],
}

const panels: HomeContent['panels'] = {
  bulletin: {
    heading: 'This Week’s Bulletin',
    bulletin: {
      title: 'Sunday, December 13, 2026',
      sunday: '2026-12-13',
      href: '/bulletins/2026-12-13.pdf',
      filesize: 120000,
      preview: null,
    },
  },
  sermon: {
    heading: 'Most Recent Sermon',
    // As the sermon lists have it (getLatestSermon)
    sermon: {
      id: 1,
      title: 'The Good Shepherd',
      slug: '2026-12-06-the-good-shepherd',
      date: '2026-12-06T16:00:00.000Z',
      service: 'morning',
      passageLabel: 'John 10:1–18',
      speaker: { id: 2, name: 'Pastor Will', slug: 'pastor-will' } as never,
      series: { id: 3, title: 'The Gospel of John', slug: 'john' } as never,
      audio: { id: 4, publicId: 'shepherd', filename: 'shepherd.mp3', duration: 1500 } as never,
    },
  },
  hymns: {
    heading: 'New Hymns',
    hymns: [
      { title: 'Be Thou My Vision', youtubeUrl: 'https://www.youtube.com/watch?v=abc' },
      { title: 'What a Savior' },
    ],
  },
}

describe('HomeHero', () => {
  it('has the one h1, the buttons as links and the service times', () => {
    render(createElement(HomeHero, { hero, serviceTimes: times }))
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('For the Glory of God')
    expect(screen.getByRole('link', { name: 'Plan a Visit' }).getAttribute('href')).toBe(
      '/about#services',
    )
    expect(screen.getByRole('link', { name: 'Learn More' }).getAttribute('href')).toBe('/about')
    // Twice in the page, one for each place; the screen shows only one of them
    expect(screen.getAllByRole('heading', { name: 'Service Times' }).length).toBeGreaterThan(0)
  })

  it('has no buttons or service times when there are none', () => {
    render(createElement(HomeHero, { hero: { ...hero, buttons: [] }, serviceTimes: [] }))
    expect(screen.queryAllByRole('link')).toHaveLength(0)
    expect(screen.queryByText('Service Times')).toBeNull()
  })

  it('leaves the photo to the words: its alt text is empty', () => {
    const { container } = render(createElement(HomeHero, { hero, serviceTimes: [] }))
    expect(container.querySelector('img')?.getAttribute('alt')).toBe('')
  })

  it('opens another website’s button as an ordinary link', () => {
    render(
      createElement(HomeHero, {
        hero: { ...hero, buttons: [{ label: 'Give', href: 'https://example.org/give' }] },
        serviceTimes: [],
      }),
    )
    const link = screen.getByRole('link', { name: 'Give' })
    expect(link.getAttribute('href')).toBe('https://example.org/give')
    expect(link.hasAttribute('target')).toBe(false)
    expect(link.hasAttribute('rel')).toBe(false)
  })
})

describe('ServiceTimes', () => {
  it('lists each service with its day and time, in order, under its heading', () => {
    render(createElement(ServiceTimes, { times }))
    const items = screen
      .getAllByRole('listitem')
      .map((li) => li.textContent?.replace(/\u00a0/g, ' '))
    expect(items).toEqual(['Sunday School · Sun 9:45 am', 'Morning Worship · Sun 11:00 am'])
    // The list the Contact page has too (tests/int/serviceWording.int.spec.ts)
    expect(screen.getByRole('heading', { level: 2, name: 'Service Times' })).toBeTruthy()
  })

  it('renders nothing without services', () => {
    const { container } = render(createElement(ServiceTimes, { times: [] }))
    expect(container.innerHTML).toBe('')
  })
})

describe('MissionBand', () => {
  it('is one paragraph, with no heading or landmark', () => {
    const { container } = render(
      createElement(MissionBand, { mission: 'We exist to glorify God.' }),
    )
    expect(screen.getByText('We exist to glorify God.').tagName).toBe('P')
    expect(screen.queryByRole('heading')).toBeNull()
    expect(container.querySelector('section')).toBeNull()
  })
})

const expectation: HomeContent['whatToExpect'] = {
  heading: 'What to Expect',
  intro: 'When we gather, we seek to hear from God. You can expect:',
  items: ['Praying together', 'Expository preaching'],
  button: { label: 'What We Believe', href: '/about#beliefs' },
  photo: photo('A congregation singing from hymnals'),
}

describe('WhatToExpect', () => {
  it('is a named region with an h2, the list, the button and the photo', () => {
    render(createElement(WhatToExpect, { content: expectation }))
    const region = screen.getByRole('region', { name: 'What to Expect' })
    expect(within(region).getByRole('heading', { level: 2 })).toBeTruthy()
    expect(
      within(region)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(expectation.items)
    expect(within(region).getByRole('link', { name: 'What We Believe' }).getAttribute('href')).toBe(
      '/about#beliefs',
    )
    expect(within(region).getByAltText('A congregation singing from hymnals')).toBeTruthy()
  })

  // Centered on a phone, so its lines are balanced (text-balance), as the panels' lines are: at
  // 390px "Hearing God’s Word read, preached and taught" left "taught" alone on its last line
  it('balances the list’s lines', () => {
    render(createElement(WhatToExpect, { content: expectation }))
    expect(screen.getByRole('list').className.split(' ')).toContain('text-balance')
  })

  it('leaves out the list and the button when the editors cleared them', () => {
    render(
      createElement(WhatToExpect, {
        content: { ...expectation, items: [], button: undefined },
      }),
    )
    expect(screen.queryByRole('list')).toBeNull()
    expect(screen.queryByRole('link')).toBeNull()
  })
})

describe('CommunityBand and PhotoStrip', () => {
  const content = (count: number): HomeContent['community'] => ({
    heading: 'Our Community',
    text: 'Join us! We would love to have you.',
    photos: Array.from({ length: count }, (_, i) => photo(`Photo ${i + 1}`)),
  })

  it('shows the heading, the sentence and the photos', () => {
    render(createElement(CommunityBand, { content: content(4) }))
    expect(screen.getByRole('region', { name: 'Our Community' })).toBeTruthy()
    expect(screen.getByText('Join us! We would love to have you.')).toBeTruthy()
    expect(screen.getAllByRole('img')).toHaveLength(4)
  })

  describe('the photo strip', () => {
    const measured = (scrollWidth: number, clientWidth: number) => {
      vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(scrollWidth)
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(clientWidth)
    }
    it('is a labeled region and a tab stop while the row scrolls', () => {
      measured(600, 375)
      const { container } = render(createElement(PhotoStrip, { photos: content(4).photos }))
      const row = screen.getByRole('region', { name: 'Photos' })
      expect(row.getAttribute('tabindex')).toBe('0')
      expect(container.querySelectorAll('[tabindex]')).toHaveLength(1)
    })

    it('is neither when the row fits', () => {
      measured(375, 375)
      const { container } = render(createElement(PhotoStrip, { photos: content(4).photos }))
      expect(screen.queryByRole('region', { name: 'Photos' })).toBeNull()
      expect(container.querySelector('[tabindex]')).toBeNull()
    })

    it('has neither in the server’s markup', () => {
      const html = renderToStaticMarkup(createElement(PhotoStrip, { photos: content(4).photos }))
      expect(html).not.toContain('tabindex')
      expect(html).not.toContain('role="region"')
    })
  })

  it('shows no more than four, and nothing for none', () => {
    const { container, rerender } = render(createElement(PhotoStrip, { photos: content(6).photos }))
    expect(screen.getAllByRole('img')).toHaveLength(4)
    rerender(createElement(PhotoStrip, { photos: [] }))
    expect(container.innerHTML).toBe('')
  })
})

const renderPanels = (override: Partial<HomeContent['panels']> = {}) =>
  render(createElement(BottomPanels, { panels: { ...panels, ...override } }))

describe('BottomPanels', () => {
  it('has three named sections, each with an h2', () => {
    renderPanels()
    for (const name of ['This Week’s Bulletin', 'Most Recent Sermon', 'New Hymns']) {
      const region = screen.getByRole('region', { name })
      expect(within(region).getByRole('heading', { level: 2, name })).toBeTruthy()
    }
  })

  describe('bulletin', () => {
    it('is one link to the PDF, named by its Sunday, with the icon until there’s a preview', () => {
      renderPanels()
      const link = screen.getByRole('link', {
        name: 'Sunday, December 13, 2026 bulletin (PDF, opens in a new tab)',
      })
      expect(link.getAttribute('href')).toBe('/bulletins/2026-12-13.pdf')
      expect(link.getAttribute('target')).toBe('_blank')
      expect(link.getAttribute('rel')).toBe('noopener noreferrer')
      expect(link.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
      expect(link.querySelector('img')).toBeNull()
      const box = link.querySelector('[data-bulletin-page]')!
      expect(box.className).toContain('aspect-[11/8.5]')
      expect(box.className).toContain('w-32')
    })

    it('shows a picture of the first page once there is one, which adds nothing to the link’s name', () => {
      renderPanels({
        bulletin: {
          ...panels.bulletin,
          bulletin: { ...panels.bulletin.bulletin!, preview: PREVIEW },
        },
      })
      const link = screen.getByRole('link', {
        name: 'Sunday, December 13, 2026 bulletin (PDF, opens in a new tab)',
      })
      const img = link.querySelector('img')!
      expect(img.getAttribute('alt')).toBe('')
      // As the site drew it or a copy Media made, as the box needs, never resized on the server;
      // below the hero, so loaded when scrolled to
      expect(img.getAttribute('src')).toBe(PREVIEW_SRC)
      expect(img.getAttribute('srcset')).toBe(previewSrcSet(1035))
      // As wide as its box: w-32, w-36 from lg up
      expect(img.getAttribute('sizes')).toBe('(min-width: 64rem) 9rem, 8rem')
      expect(img.getAttribute('width')).toBe('800')
      expect(img.getAttribute('height')).toBe('1035')
      expect(img.getAttribute('loading')).toBe('lazy')
      expect(link.querySelector('svg')).toBeNull()
      // In the same landscape box as the icon, so the panel is as tall with either
      const box = link.querySelector('[data-bulletin-page]')!
      expect(box.className).toContain('aspect-[11/8.5]')
      expect(box.className).toContain('w-32')
    })

    it('links to the earlier bulletins', () => {
      renderPanels()
      const region = screen.getByRole('region', { name: 'This Week’s Bulletin' })
      const link = within(region).getByRole('link', { name: 'Earlier bulletins' })
      expect(link.getAttribute('href')).toBe('/bulletins')
    })

    // Its lines balanced (text-balance), as each panel's and band's line saying what will be there,
    // so a narrow panel never leaves one word alone on the last line
    it('says so, with no link, before the first bulletin', () => {
      renderPanels({ bulletin: { heading: 'This Week’s Bulletin', bulletin: null } })
      const region = screen.getByRole('region', { name: 'This Week’s Bulletin' })
      const line = within(region).getByText(
        'The newest bulletin will be here after Sunday morning.',
      )
      expect(line.className.split(' ')).toContain('text-balance')
      expect(within(region).queryByRole('link')).toBeNull()
    })
  })

  describe('sermon', () => {
    const sermonPanel = () => screen.getByRole('region', { name: 'Most Recent Sermon' })

    it('has a play button, the title linked to the sermon, speaker, day and the list button', () => {
      renderPanels()
      const region = sermonPanel()
      expect(within(region).getByRole('button', { name: 'Play The Good Shepherd' })).toBeTruthy()
      expect(
        within(region).getByRole('link', { name: 'The Good Shepherd' }).getAttribute('href'),
      ).toBe('/sermons/2026-12-06-the-good-shepherd')
      expect(within(region).getByRole('heading', { level: 3 }).textContent).toBe(
        'The Good Shepherd',
      )
      // Was: the name alone; linked, as on the Sermons page
      expect(within(region).getByRole('link', { name: 'Pastor Will' }).getAttribute('href')).toBe(
        '/sermons/speakers/pastor-will',
      )
      expect(within(region).getByText('Sunday, December 6, 2026').getAttribute('datetime')).toBe(
        '2026-12-06T16:00:00.000Z',
      )
      expect(
        within(region).getByRole('link', { name: 'View All Sermons' }).getAttribute('href'),
      ).toBe('/sermons')
    })

    // One card, SermonCard, for the latest sermon here and on the Sermons page
    it('is the Sermons page’s card, in the home page’s look', () => {
      renderPanels()
      const card = sermonPanel().querySelector<HTMLElement>('[data-sermon-card]')!
      // Centered, 22px from the home page's play button to the words
      expect(card.className.split(' ')).toEqual(
        expect.arrayContaining(['items-center', 'justify-center', 'gap-[1.375rem]']),
      )
      const play = within(card).getByRole('button', { name: 'Play The Good Shepherd' })
      expect(play.className).toContain('md:size-[3.25rem]')
      // The speaker at 15px, as on the Sermons page
      expect(within(card).getByText('Pastor Will').parentElement?.className).toContain(
        'text-[0.9375rem]',
      )
      // Neither frame draws the service, the length, the passage, the series or the download
      expect(card.textContent).toBe('The Good ShepherdPastor WillSunday, December 6, 2026')
    })

    it('shows the title and speaker with curly quotes, and the day in Coloma', () => {
      renderPanels({
        sermon: {
          heading: 'Most Recent Sermon',
          sermon: {
            ...panels.sermon.sermon!,
            title: `God's "Good" News`,
            // 10:30 pm on Sunday in Coloma, Monday in UTC
            date: '2026-12-07T03:30:00.000Z',
            speaker: { id: 2, name: "Dan O'Brien", slug: 'dan-obrien' } as never,
          },
        },
      })
      const region = sermonPanel()
      expect(within(region).getByRole('heading', { level: 3 }).textContent).toBe(
        'God’s “Good” News',
      )
      expect(within(region).getByRole('link', { name: 'Dan O’Brien' })).toBeTruthy()
      expect(within(region).getByText('Sunday, December 6, 2026')).toBeTruthy()
    })

    it('has no play button when the recording has no address yet, and no speaker unnamed', () => {
      renderPanels({
        sermon: {
          heading: 'Most Recent Sermon',
          sermon: {
            ...panels.sermon.sermon!,
            audio: { id: 4, publicId: null, filename: 'x.mp3' } as never,
            speaker: null,
          },
        },
      })
      const region = sermonPanel()
      expect(within(region).queryByRole('button')).toBeNull()
      expect(within(region).getByRole('link', { name: 'The Good Shepherd' })).toBeTruthy()
      expect(within(region).queryByText('Pastor Will')).toBeNull()
    })

    it('says so when there are no sermons, and keeps the button', () => {
      renderPanels({ sermon: { heading: 'Most Recent Sermon', sermon: null } })
      const region = screen.getByRole('region', { name: 'Most Recent Sermon' })
      // The words the Sermons page and the sermon index pages use (EMPTY)
      const line = within(region).getByText('No sermons yet.')
      expect(line.className.split(' ')).toContain('text-balance')
      expect(within(region).getByRole('link', { name: 'View All Sermons' })).toBeTruthy()
    })
  })

  describe('hymns', () => {
    const hymnsProps = (hymns: HomeContent['panels']['hymns']['hymns']) =>
      ({ content: { heading: 'New Hymns', hymns } }) as ComponentProps<typeof HymnsPanel>

    it('links a hymn with a recording in a new tab, and says so', () => {
      renderPanels()
      const link = screen.getByRole('link', {
        name: 'Be Thou My Vision (YouTube, opens in a new tab)',
      })
      expect(link.getAttribute('href')).toBe('https://www.youtube.com/watch?v=abc')
      expect(link.getAttribute('target')).toBe('_blank')
      expect(link.getAttribute('rel')).toContain('noopener')
    })

    it('shows a hymn without a recording as plain text', () => {
      renderPanels()
      const item = screen.getByText('What a Savior')
      expect(item.tagName).toBe('LI')
      expect(item.querySelector('a')).toBeNull()
    })

    it('does not link an address that is not https', () => {
      render(
        createElement(
          HymnsPanel,
          hymnsProps([{ title: 'Odd', youtubeUrl: 'javascript:alert(1)' }]),
        ),
      )
      expect(screen.queryByRole('link')).toBeNull()
      expect(screen.getByText('Odd')).toBeTruthy()
    })

    it('says so when there are none', () => {
      render(createElement(HymnsPanel, hymnsProps([])))
      expect(screen.getByText('New hymns will be listed here.').className.split(' ')).toContain(
        'text-balance',
      )
    })
  })
})
