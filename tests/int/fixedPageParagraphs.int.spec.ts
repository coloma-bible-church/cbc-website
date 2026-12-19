import { cleanup, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

// The About page's sections come from its page module, which also reads the page; only the
// sections are drawn here
vi.mock('@payload-config', () => ({ default: Promise.resolve({}) }))
vi.mock('next/headers', () => ({ draftMode: async () => ({ isEnabled: false }) }))

import { AboutSections } from '@/AboutPage/Component'
import type { AboutContent } from '@/AboutPage/types'
import { MissionBand } from '@/HomePage/components/MissionBand'
import { WhatToExpect } from '@/HomePage/components/WhatToExpect'
import type { HomeContent } from '@/HomePage/types'
import type { Photo } from '@/utilities/mediaPhoto'

afterEach(cleanup)

const photo: Photo = { image: { src: '/test.jpg', width: 1200, height: 800 }, alt: '' }

// Typed with a blank line between paragraphs, and a line break inside the second
const TYPED = 'We exist to glorify God.\n\nTo that end, we\nproclaim Christ.'
const PARAGRAPHS = ['We exist to glorify God.', 'To that end, we proclaim Christ.']

const paragraphsIn = (element: Element) =>
  [...element.querySelectorAll('p')].map((p) => p.textContent)

describe('the fixed pages’ one-paragraph fields', () => {
  it('start a new paragraph at a blank line in the home page’s mission', () => {
    const { container } = render(createElement(MissionBand, { mission: TYPED }))
    expect(paragraphsIn(container)).toEqual(PARAGRAPHS)
    // One paragraph, as most missions are, is still just that
    cleanup()
    const one = render(createElement(MissionBand, { mission: 'We exist to glorify God.' }))
    expect(paragraphsIn(one.container)).toEqual(['We exist to glorify God.'])
  })

  it('start a new paragraph at a blank line in What to expect’s introduction', () => {
    const content: HomeContent['whatToExpect'] = {
      heading: 'What to Expect',
      intro: TYPED,
      items: [],
      photo,
    }
    render(createElement(WhatToExpect, { content }))
    const region = screen.getByRole('region', { name: 'What to Expect' })
    expect(paragraphsIn(region)).toEqual(PARAGRAPHS)
  })

  it('start a new paragraph at a blank line in the About page’s Why and Who', () => {
    const content: AboutContent = {
      hero: { heading: 'About Our Church', photo },
      constitution: null,
      why: TYPED,
      who: 'We are a community.\n\nWe love to live in community.',
      services: [],
      beliefs: { summary: '', articles: [], fullStatement: null },
      cta: { heading: 'Looking for a church community?', button: null },
    }
    const { container } = render(createElement(AboutSections, { content }))
    expect(paragraphsIn(container.querySelector('#why')!)).toEqual(PARAGRAPHS)
    expect(paragraphsIn(container.querySelector('#who')!)).toEqual([
      'We are a community.',
      'We love to live in community.',
    ])
  })
})
