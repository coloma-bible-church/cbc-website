import { cleanup, render, screen } from '@testing-library/react'
import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'

import { BandBlock } from '@/blocks/Band/Component'
import { PhotoAndTextBlock } from '@/blocks/PhotoAndText/Component'
import { QuestionsBlock } from '@/blocks/Questions/Component'
import { ButtonLink } from '@/components/ButtonLink'
import { toLink, toLinks } from '@/components/ButtonLink/toLink'
import { Paragraphs } from '@/components/Paragraphs'
import { Split } from '@/components/Split'
import type { Media } from '@/payload-types'

afterEach(cleanup)

describe('a button an editor filled in', () => {
  it('trims its words and address, and leaves out a half-written one', () => {
    expect(toLink({ label: ' Plan a Visit ', url: ' /about#services ' })).toEqual({
      label: 'Plan a Visit',
      href: '/about#services',
    })
    for (const link of [
      null,
      undefined,
      {},
      { label: 'Give', url: ' ' },
      { label: ' ', url: '/give' },
      { label: null, url: '/give' },
    ]) {
      expect(toLink(link), JSON.stringify(link)).toBeNull()
    }
  })

  it('keeps a row of buttons in order, without the half-written ones', () => {
    expect(
      toLinks([
        { label: 'Plan a Visit', url: '/about#services' },
        { label: 'Half', url: '' },
        { label: 'Watch', url: '/sermons' },
      ]),
    ).toEqual([
      { label: 'Plan a Visit', href: '/about#services' },
      { label: 'Watch', href: '/sermons' },
    ])
    expect(toLinks(null)).toEqual([])
  })
})

describe('ButtonLink', () => {
  const link = (href: string) => {
    render(createElement(ButtonLink, { link: { label: 'Go', href } }))
    const element = screen.getByRole('link', { name: 'Go' })
    cleanup()
    return element
  }

  // The site's Referrer-Policy already tells another site only this one's address, not the page,
  // and a link in the same tab leaves no window behind, so a rel would add nothing
  it('goes to another address in the same tab, as any link does', () => {
    for (const href of [
      'https://example.org/give',
      'mailto:office@example.org',
      'tel:+12695550100',
      '//example.org/give',
    ]) {
      const element = link(href)
      expect(element.getAttribute('href')).toBe(href)
      expect(element.hasAttribute('rel'), href).toBe(false)
      expect(element.hasAttribute('target')).toBe(false)
    }
  })

  it('goes to a page on this site as any link on it does, with nothing extra', () => {
    for (const href of ['/about#services', '#beliefs']) {
      const element = link(href)
      expect(element.getAttribute('href')).toBe(href)
      expect(element.hasAttribute('rel')).toBe(false)
    }
  })
})

describe('Split', () => {
  const media = {
    id: 1,
    alt: 'A school in Kenya',
    url: '/api/media/file/kenya.jpg',
    mimeType: 'image/jpeg',
    width: 1200,
    height: 800,
    focalX: 40,
    focalY: 60,
    updatedAt: '2026-12-01T00:00:00.000Z',
    createdAt: '2026-12-01T00:00:00.000Z',
  } as Media

  /** A Split with a paragraph of words beside its photo */
  const split = (photo: ComponentProps<typeof Split>['photo'], words: string) =>
    createElement(Split, { photo } as ComponentProps<typeof Split>, createElement('p', null, words))

  it('draws its photo, with its alt text and focal point, as the other photo boxes do', () => {
    render(split({ media, alt: media.alt!, position: '40% 60%' }, 'Words.'))
    const img = screen.getByRole('img', { name: 'A school in Kenya' })
    expect(img.style.objectPosition).toBe('40% 60%')
    expect(img.className).toBe('object-cover')
    // Payload's own copy, never resized on the server
    expect(img.getAttribute('src')).toMatch(/^\/api\/media\/file\/kenya\.jpg/)
  })

  it('takes a built-in photo, and leaves its half empty without one', () => {
    const picture = { src: '/test.jpg', width: 1200, height: 800 }
    const built = render(split({ image: picture, alt: '' }, 'A'))
    expect(built.container.querySelector('img')?.getAttribute('alt')).toBe('')
    cleanup()
    const empty = render(split(undefined, 'B'))
    expect(empty.container.querySelector('img')).toBeNull()
    expect(screen.getByText('B')).toBeTruthy()
  })
})

describe('the sections that show paragraphs an editor typed', () => {
  const TYPED = 'One.\n\nTwo\nlines.'

  /** The paragraphs as the shared Paragraphs component draws them, with the classes given */
  const shared = (className: string) =>
    renderToStaticMarkup(createElement(Paragraphs, { className, text: TYPED }))

  it('draw them with the shared Paragraphs: a band, a photo and text, and a question', () => {
    const band = render(
      createElement(BandBlock, {
        block: { blockType: 'band', color: 'accent', heading: 'Who', text: TYPED },
        id: 'b',
      }),
    )
    const words = band.container.querySelector('p')!.parentElement!
    expect(words.outerHTML).toBe(
      shared('max-w-[42.25rem] text-[1.1875rem] leading-[1.35] font-bold lg:text-xl'),
    )
    cleanup()

    const photoAndText = render(
      createElement(PhotoAndTextBlock, {
        // A photo that's no longer in Media: the box stays empty
        block: {
          blockType: 'photoAndText',
          photo: 1,
          photoSide: 'left',
          heading: 'Kenya',
          text: TYPED,
        },
        id: 'p',
      }),
    )
    expect(photoAndText.container.querySelector('p')!.parentElement!.outerHTML).toBe(
      shared('mt-2 text-body'),
    )
    cleanup()

    const questions = render(
      createElement(QuestionsBlock, {
        block: { blockType: 'questions', items: [{ title: 'How can I help?', text: TYPED }] },
        id: 'q',
      }),
    )
    const answer = questions.container.querySelector('p')!.parentElement!
    // The Accordion's line height, which it gives only paragraphs right inside its panel
    expect(answer.outerHTML).toBe(shared('leading-[1.6]'))
    expect(answer.parentElement!.className).toContain('[&>p]:leading-[1.6]')
  })
})
