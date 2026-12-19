import { cleanup, render, screen } from '@testing-library/react'
import { imageConfigDefault } from 'next/dist/shared/lib/image-config'
import { ImageConfigContext } from 'next/dist/shared/lib/image-config-context.shared-runtime'
import { createElement, type ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ContactHero } from '@/ContactPage/components/ContactHero'
import { Hero } from '@/components/Hero'
import { PhotoRows } from '@/components/PhotoRows'
import { buttonVariants } from '@/components/ui/button'
import { HomeHero } from '@/HomePage/components/HomeHero'
import { PhotoStrip } from '@/HomePage/components/PhotoStrip'
import { WhatToExpect } from '@/HomePage/components/WhatToExpect'
import type { Media } from '@/payload-types'
import { ResourcesHero } from '@/ResourcesPage/components/ResourcesHero'
import { SermonsHero } from '@/SermonsPage/components/SermonsHero'
import { mediaPhoto, type Photo } from '@/utilities/mediaPhoto'

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  document.head.querySelectorAll('link').forEach((link) => link.remove())
})

const picture = { src: '/test.jpg', width: 1200, height: 900 }

// A photo chosen from Media, as mediaPhoto gives it
const media = {
  id: 1,
  alt: 'The church in spring',
  url: '/api/media/file/church.jpg',
  mimeType: 'image/jpeg',
  width: 2400,
  height: 1600,
  focalX: 50,
  focalY: 30,
  updatedAt: '2026-12-01T00:00:00.000Z',
  createdAt: '2026-12-01T00:00:00.000Z',
  sizes: {
    thumbnail: { url: '/api/media/file/church-300x200.jpg', width: 300, height: 200 },
    square: { url: '/api/media/file/church-500x500.jpg', width: 500, height: 500 },
    small: { url: '/api/media/file/church-600x400.jpg', width: 600, height: 400 },
    medium: { url: '/api/media/file/church-900x600.jpg', width: 900, height: 600 },
    large: { url: '/api/media/file/church-1400x933.jpg', width: 1400, height: 933 },
    xlarge: { url: '/api/media/file/church-1920x1280.jpg', width: 1920, height: 1280 },
    og: { url: '/api/media/file/church-1200x630.jpg', width: 1200, height: 630 },
  },
} as Media

// The version every one of its addresses carries: when it was last saved
const versionOf = (saved: string) => `?${encodeURIComponent(saved)}`
const V = versionOf(media.updatedAt)
// Payload's copies of the same shape, smallest first, and the photo itself
const FILES = [
  ['church-300x200.jpg', 300],
  ['church-600x400.jpg', 600],
  ['church-900x600.jpg', 900],
  ['church-1400x933.jpg', 1400],
  ['church-1920x1280.jpg', 1920],
  ['church.jpg', 2400],
] as const
const SRCSET = (base: string, saved = media.updatedAt) =>
  FILES.map(([name, width]) => `${base}/${name}${versionOf(saved)} ${width}w`).join(', ')

// The same photo saved again, whose addresses the page hasn't hinted at yet: React gives each hint
// to a document once
const savedAgain = (day: number): Media => ({
  ...media,
  updatedAt: `2026-12-${String(day).padStart(2, '0')}T00:00:00.000Z`,
})

// How wide a full hero's photo is drawn: wider than a phone's screen, as the hero is taller than
// the photo's shape there and object-cover enlarges it
const FULL_SIZES = '(min-width: 40rem) 100vw, (min-width: 30rem) 120vw, 145vw'

/** The hero's section, its photo and its overlay, with the qualities next.config.ts allows */
function renderHero(props: Partial<ComponentProps<typeof Hero>>) {
  const { container } = render(
    createElement(
      ImageConfigContext.Provider,
      { value: { ...imageConfigDefault, qualities: [75, 100] } },
      createElement(Hero, { heading: 'Sermons', ...props }),
    ),
  )
  const section = container.querySelector('section')!
  return {
    section,
    img: container.querySelector('img'),
    overlay: section.querySelector('div[aria-hidden]')!,
  }
}

const quality = (img: HTMLImageElement | null) =>
  new URL(img!.getAttribute('src')!, 'http://localhost').searchParams.get('q')

describe('the hero', () => {
  it('multiplies the navy into a page’s photo, which it asks for at quality 75', () => {
    const photo: Photo = { image: picture, alt: 'Not read out', position: '50% 20%' }
    const { img, overlay } = renderHero({ photo })
    expect(overlay.classList.contains('mix-blend-multiply')).toBe(true)
    expect(quality(img)).toBe('75')
    // The heading says what the page is
    expect(img?.getAttribute('alt')).toBe('')
    expect(img?.style.objectPosition).toBe('50% 20%')
  })

  it('takes a photo from Media over the built-in one, at its focal point', () => {
    const { img, overlay } = renderHero({
      photo: { media, image: picture, alt: '', position: '50% 30%' },
    })
    // Payload's own copies, for the browser to pick from, never resized on the server
    expect(img?.getAttribute('src')).toBe(`/api/media/file/church.jpg${V}`)
    expect(img?.getAttribute('srcset')).toBe(SRCSET('/api/media/file'))
    expect(img?.getAttribute('sizes')).toBe(FULL_SIZES)
    expect(img?.style.objectPosition).toBe('50% 30%')
    expect(overlay.classList.contains('mix-blend-multiply')).toBe(true)
  })

  it('fills the hero with it as next/image did, and fetches it first', () => {
    const photo = savedAgain(2)
    const { img } = renderHero({ photo: { media: photo, alt: '' } })
    expect(img?.style.position).toBe('absolute')
    expect(img?.style.width).toBe('100%')
    expect(img?.style.height).toBe('100%')
    expect(img?.className).toBe('object-cover')
    // Media's focal point, without one given
    expect(img?.style.objectPosition).toBe('50% 30%')
    expect(img?.hasAttribute('loading')).toBe(false)
    expect(img?.getAttribute('fetchpriority')).toBe('high')
    expect(img?.getAttribute('decoding')).toBe('async')
    const hint = document.head.querySelector('link[rel="preload"][as="image"]')!
    expect(hint.getAttribute('imagesrcset')).toBe(SRCSET('/api/media/file', photo.updatedAt))
    expect(hint.getAttribute('imagesizes')).toBe(FULL_SIZES)
    expect(hint.getAttribute('fetchpriority')).toBe('high')
  })

  it('loads it straight from storage when MEDIA_PUBLIC_URL is set', () => {
    const base = 'https://stexample.blob.core.windows.net/media'
    vi.stubEnv('MEDIA_PUBLIC_URL', base)
    const { img } = renderHero({ photo: { media, alt: '' } })
    expect(img?.getAttribute('src')).toBe(`${base}/church.jpg${V}`)
    expect(img?.getAttribute('srcset')).toBe(SRCSET(base))
    expect(
      document.head.querySelector('link[rel="preload"][as="image"]')?.getAttribute('imagesrcset'),
    ).toBe(SRCSET(base))
    expect(document.head.querySelector('link[rel="preconnect"]')?.getAttribute('href')).toBe(
      'https://stexample.blob.core.windows.net',
    )
  })

  it('asks for a copy as wide as a full hero draws the photo, and the screen’s width for a low one', () => {
    const photo = { media, alt: '' }
    // Home's and About's: on a 390-pixel phone the hero is about 351 pixels tall, so a 3:2 photo is
    // drawn about 527 wide (135vw), which 100vw would leave a copy too narrow for
    expect(renderHero({ photo }).img?.getAttribute('sizes')).toBe(FULL_SIZES)
    cleanup()
    // Sermons', Resources' and Contact's, 280 pixels tall on a phone, and an inner page's
    expect(renderHero({ photo, short: true }).img?.getAttribute('sizes')).toBe('100vw')
    cleanup()
    expect(renderHero({ photo, compact: true }).img?.getAttribute('sizes')).toBe('100vw')
    cleanup()
    // A built-in photo too, which next/image picks its size for by the same sizes
    expect(renderHero({ photo: { image: picture, alt: '' } }).img?.getAttribute('sizes')).toBe(
      FULL_SIZES,
    )
  })

  it('leaves out a photo’s alt text from Media too: the heading says what the page is', () => {
    // As a page's photo, from the fixed pages' globals or a page's heading in Pages…
    expect(renderHero({ photo: mediaPhoto(media) }).img?.getAttribute('alt')).toBe('')
    cleanup()
    // …and on the home page
    const { container } = render(
      createElement(HomeHero, {
        hero: { heading: 'For the Glory of God', photo: mediaPhoto(media)!, buttons: [] },
        serviceTimes: [],
      }),
    )
    expect(container.querySelector('img')?.getAttribute('alt')).toBe('')
  })

  it('lays the navy over a hero without a photo, which multiplying would turn near-black', () => {
    const { img, overlay } = renderHero({ compact: true })
    expect(img).toBeNull()
    expect(overlay.classList.contains('mix-blend-multiply')).toBe(false)
  })

  it('always multiplies the navy into a photo, and asks for a built-in one at quality 75', () => {
    // A built-in photo, a Media photo with a built-in one under it, and a Media photo alone
    for (const photo of [
      { image: picture, alt: '' },
      { media, image: picture, alt: '' },
      { media, alt: '' },
    ]) {
      const { img, overlay } = renderHero({ photo })
      expect(overlay.classList.contains('mix-blend-multiply')).toBe(true)
      // Payload's own copies of a Media photo are fetched as they are, never resized with a quality
      expect(quality(img)).toBe(photo.media ? null : '75')
      cleanup()
    }
  })

  it('makes a heading alone short on a phone, and full height from lg up', () => {
    const { section } = renderHero({
      align: 'center',
      photo: { image: picture, alt: '' },
      short: true,
    })
    const classes = [...section.classList]
    expect(classes).toEqual(
      expect.arrayContaining(['min-h-[17.5rem]', 'lg:min-h-hero', 'pb-header']),
    )
    expect(classes).not.toContain('min-h-hero')
    expect(classes).not.toContain('min-h-0')
    // A compact hero's padding
    expect(section.querySelector('.container')?.className).toContain('py-8')
  })

  it('is the same short photo hero on Sermons, Resources and Contact', () => {
    const hero = { heading: 'Resources', photo: { image: picture, alt: '' } }
    const short = renderHero({
      align: 'center',
      heading: 'Resources',
      photo: hero.photo,
      short: true,
    })
    const sermons = render(createElement(SermonsHero, { hero }))
    const resources = render(createElement(ResourcesHero, { hero }))
    const contact = render(createElement(ContactHero, { hero }))
    for (const { container } of [sermons, resources, contact]) {
      const section = container.querySelector('section')!
      expect(section.className).toBe(short.section.className)
      expect(section.querySelector('div[aria-hidden]')?.className).toBe(short.overlay.className)
    }
  })

  it('names the Sermons page to screen readers, whatever its heading says', () => {
    const { container } = render(
      createElement(SermonsHero, {
        hero: { heading: 'Hear the Word', photo: { image: picture, alt: '' } },
      }),
    )
    const h1 = container.querySelector('h1')!
    expect(h1.innerHTML).toBe('<span class="sr-only">Sermons: </span>Hear the Word')
    expect(h1.textContent).toBe('Sermons: Hear the Word')
  })
})

describe('photos from Media elsewhere', () => {
  // The same photo as the hero's, whose alt text says what it shows
  const photo = mediaPhoto(media)!

  it('keep their alt text: a service row, the community strip and What to Expect', () => {
    render(
      createElement(PhotoRows, {
        heading: 'Services',
        id: 'services',
        rows: [{ name: 'Sunday School', when: 'Sundays 9:45 am', lines: [], photo }],
      }),
    )
    render(createElement(PhotoStrip, { photos: [photo] }))
    render(
      createElement(WhatToExpect, {
        content: { heading: 'What to Expect', intro: 'A warm welcome.', items: [], photo },
      }),
    )
    expect(screen.getAllByRole('img', { name: 'The church in spring' })).toHaveLength(3)
  })

  it('ask for a copy as wide as the photo is drawn, which object-cover makes wider than its box', () => {
    // The community strip: 4:3 boxes 38vw wide on a phone, so a 3:2 photo is drawn about 43vw
    const strip = render(createElement(PhotoStrip, { photos: [photo] }))
    expect(strip.container.querySelector('img')?.getAttribute('sizes')).toBe(
      '(min-width: 48rem) 25vw, 43vw',
    )
    // What to Expect: from lg up, half the width but at least 39.625rem tall, so a 3:2 photo is
    // drawn about 59.4rem wide until half the screen is wider
    const split = render(
      createElement(WhatToExpect, {
        content: { heading: 'What to Expect', intro: 'A warm welcome.', items: [], photo },
      }),
    )
    expect(split.container.querySelector('img')?.getAttribute('sizes')).toBe(
      '(min-width: 120rem) 50vw, (min-width: 64rem) 60rem, 100vw',
    )
  })
})

describe('the home page’s header', () => {
  const hero = {
    heading: 'For the Glory of God',
    photo: { image: picture, alt: '' },
    buttons: [
      { label: 'Plan a Visit', href: '/about' },
      { label: 'Watch', href: '/sermons' },
    ],
  }
  const serviceTimes = [
    { title: 'Sunday School', when: 'Sun\u00a09:45\u00a0am' },
    { title: 'Morning Worship', when: 'Sun\u00a011:00\u00a0am' },
  ]
  const renderHome = () =>
    render(
      createElement(
        ImageConfigContext.Provider,
        { value: { ...imageConfigDefault, qualities: [75, 100] } },
        createElement(HomeHero, { hero, serviceTimes }),
      ),
    )

  it('titles the service times in Manrope SemiBold, as the frame draws them', () => {
    renderHome()
    // Shown twice: in the corner from xl up, and under the buttons below that
    const headings = screen.getAllByRole('heading', { name: 'Service Times' })
    expect(headings).toHaveLength(2)
    for (const heading of headings) {
      expect(heading.className.split(' ')).toEqual(
        expect.arrayContaining(['font-sans', 'font-semibold']),
      )
    }
  })

  // The header's menu is centered, so a box pinned to the window's right edge drifted away from it
  // on a screen wider than the 1440px frame
  it('places the service times in the header’s 1440px frame, beside its menu', () => {
    const { container } = renderHome()
    // 90rem (1440px at the default 16px) so the box scales with the text, as the xl breakpoint
    // and the menu do; a fixed 1440px let the menu overlap the service times at 200% text
    const corner = container.querySelector('section > .max-w-\\[90rem\\]')!
    expect(corner).not.toBeNull()
    expect(corner.className).not.toMatch(/max-w-\[\d+px\]/)
    expect(corner.className.split(' ')).toEqual(
      expect.arrayContaining(['absolute', 'inset-x-0', 'top-0', 'mx-auto', 'hidden', 'xl:block']),
    )
    const block = corner.firstElementChild!
    // x 1145 of the frame's 1440, level with the logo
    expect(block.className.split(' ')).toEqual(
      expect.arrayContaining(['absolute', 'top-[2.0625rem]', 'left-[79.5%]']),
    )
    expect(block.className).not.toContain('right-')
    expect(block.querySelector('h2')?.textContent).toBe('Service Times')
  })

  it('makes its two buttons the frame’s equal 135px from md, and leaves other buttons alone', () => {
    renderHome()
    const buttons = [
      screen.getByRole('link', { name: 'Plan a Visit' }),
      screen.getByRole('link', { name: 'Watch' }),
    ]
    for (const button of buttons) {
      expect(button.className.split(' ')).toContain('md:min-w-[8.4375rem]')
    }
    expect(buttons[0].className).toBe(buttons[1].className)
    expect(buttonVariants()).not.toContain('min-w-')
  })
})

describe('the About page’s service rows', () => {
  const photo = { image: picture, alt: '' }

  it('set what to say about a service at 20px on a desktop, and the smaller size on a phone', () => {
    const { container } = render(
      createElement(PhotoRows, {
        heading: 'Services',
        id: 'services',
        rows: [
          {
            name: 'Sunday School',
            when: 'Sundays 9:45 am',
            lines: ['Classes for all ages.'],
            photo,
          },
          {
            name: 'Prayer Meeting',
            when: 'Wednesdays 7:00 pm',
            lines: ['Prayer.', 'Bible study.'],
            photo,
          },
        ],
      }),
    )
    const paragraph = screen.getByText('Classes for all ages.')
    const list = screen.getByText('Bible study.').closest('ul')!
    for (const element of [paragraph, list]) {
      expect(element.className.split(' ')).toEqual(
        expect.arrayContaining(['text-body-sm', 'lg:text-body', 'leading-[1.5]']),
      )
    }
    expect(container.querySelectorAll('.lg\\:text-body')).toHaveLength(2)
  })
})
