import { cleanup, render, screen } from '@testing-library/react'
import { imageConfigDefault } from 'next/dist/shared/lib/image-config'
import { ImageConfigContext } from 'next/dist/shared/lib/image-config-context.shared-runtime'
import { createElement, type ComponentProps } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { ServiceRows } from '@/AboutPage/components/ServiceRows'
import { ContactHero } from '@/ContactPage/components/ContactHero'
import { Hero } from '@/components/Hero'
import { HomeHero } from '@/HomePage/components/HomeHero'
import { PhotoStrip } from '@/HomePage/components/PhotoStrip'
import { WhatToExpect } from '@/HomePage/components/WhatToExpect'
import type { Media } from '@/payload-types'
import { ResourcesHero } from '@/ResourcesPage/components/ResourcesHero'
import { SermonsHero } from '@/SermonsPage/components/SermonsHero'
import { mediaPhoto, type Photo } from '@/utilities/mediaPhoto'

afterEach(cleanup)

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
} as Media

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
    const src = new URL(img!.getAttribute('src')!, 'http://localhost')
    expect(src.searchParams.get('url')).toContain('/api/media/file/church.jpg')
    expect(src.searchParams.get('q')).toBe('75')
    expect(img?.style.objectPosition).toBe('50% 30%')
    expect(overlay.classList.contains('mix-blend-multiply')).toBe(true)
  })

  it('treats a picture given piece by piece the same way (the Sermons page’s)', () => {
    const { img, overlay } = renderHero({ image: picture })
    expect(overlay.classList.contains('mix-blend-multiply')).toBe(true)
    expect(quality(img)).toBe('75')
    expect(img?.getAttribute('alt')).toBe('')
  })

  it('leaves out a photo’s alt text from Media too: the heading says what the page is', () => {
    // As a page's photo, from the fixed pages' globals or a page's heading in Pages…
    expect(renderHero({ photo: mediaPhoto(media) }).img?.getAttribute('alt')).toBe('')
    cleanup()
    // …given on its own…
    expect(renderHero({ media }).img?.getAttribute('alt')).toBe('')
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

  it('keeps the overlay and quality it’s given', () => {
    const { img, overlay } = renderHero({ image: picture, overlay: 'normal', imageQuality: 100 })
    expect(overlay.classList.contains('mix-blend-multiply')).toBe(false)
    expect(quality(img)).toBe('100')
  })

  it('makes a heading alone short on a phone, and full height from lg up', () => {
    const { section } = renderHero({ align: 'center', image: picture, short: true })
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
      createElement(ServiceRows, {
        services: [{ name: 'Sunday School', when: 'Sundays 9:45 am', lines: [], photo }],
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
})
