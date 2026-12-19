import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

// The About page's sections come from its page module, which also reads the page; only the
// sections are drawn here
vi.mock('@payload-config', () => ({ default: Promise.resolve({}) }))
vi.mock('next/headers', () => ({ draftMode: async () => ({ isEnabled: false }) }))

import { AboutSections } from '@/AboutPage/Component'
import { AboutHero } from '@/AboutPage/components/AboutHero'
import { BeliefsBand } from '@/AboutPage/components/BeliefsBand'
import { ConstitutionButton } from '@/AboutPage/components/ConstitutionButton'
import type { AboutContent } from '@/AboutPage/types'
import type { Photo } from '@/utilities/mediaPhoto'
import { Accordion } from '@/components/Accordion'
import { CtaBand } from '@/components/CtaBand'
import { LabeledBand } from '@/components/LabeledBand'
import { PhotoRows } from '@/components/PhotoRows'

afterEach(cleanup)

const picture = { src: '/test.jpg', width: 1200, height: 600 }
const photo = (alt = ''): Photo => ({ image: picture, alt })

const constitution: NonNullable<AboutContent['constitution']> = {
  label: 'Read Our Constitution',
  href: 'https://example.org/constitution',
  isFile: false,
}

const services: AboutContent['services'] = [
  { name: 'Sunday School', when: 'Sunday, 9:45 am', lines: ['One line.'], photo: photo('A') },
  {
    name: 'Sunday Morning Worship',
    when: 'Sunday, 11:00 am',
    lines: ['We sing.', 'We pray.', 'We read.'],
    photo: photo('B'),
  },
  { name: 'Sunday Evening Worship', when: 'Sunday, 6:00 pm', lines: ['Songs.'], photo: photo('C') },
  {
    name: 'Wednesday Bible Study',
    when: 'Wednesday, 6:30 pm',
    lines: ['Study.', 'Prayer.'],
    photo: photo(''),
  },
]

const beliefs: AboutContent['beliefs'] = {
  summary: 'We believe the Bible is God’s Word.',
  articles: [
    { title: 'The One True God', paragraphs: ['First paragraph.', 'Second paragraph.'] },
    { title: 'Scripture', paragraphs: ['Only one.'] },
  ],
  fullStatement: null,
}

describe('the About page hero', () => {
  const hero = { heading: 'About Our Church', photo: photo() }

  it('has the page’s one h1 and a button that opens the constitution in a new tab', () => {
    render(createElement(AboutHero, { constitution, hero }))
    expect(screen.getByRole('heading', { level: 1, name: 'About Our Church' })).toBeTruthy()
    const link = screen.getByRole('link', { name: /Read Our Constitution/ })
    expect(link.getAttribute('href')).toBe(constitution.href)
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toContain('noopener')
    expect(link.textContent).toContain('opens in a new tab')
  })

  it('draws no button without a constitution', () => {
    render(createElement(AboutHero, { constitution: null, hero }))
    expect(screen.queryByRole('link')).toBeNull()
  })
})

describe('the constitution button', () => {
  it('says when it opens a PDF, and that it opens in a new tab, as every new-tab link does', () => {
    render(
      createElement(ConstitutionButton, {
        constitution: { ...constitution, href: '/api/media/file/c.pdf', isFile: true },
      }),
    )
    const pdf = screen.getByRole('link', {
      name: 'Read Our Constitution (PDF, opens in a new tab)',
    })
    expect(pdf.getAttribute('target')).toBe('_blank')
    cleanup()
    render(createElement(ConstitutionButton, { constitution }))
    expect(screen.getByRole('link').textContent).toBe('Read Our Constitution (opens in a new tab)')
  })

  it('draws nothing with no constitution', () => {
    const { container } = render(createElement(ConstitutionButton, { constitution: null }))
    expect(container.innerHTML).toBe('')
  })
})

describe('the labeled bands', () => {
  it('name their headings in full, and show the big word in capitals through CSS', () => {
    const band = (
      label: string,
      srLabel: string,
      id: string,
      bandName: 'navy' | 'accent' | 'light-gray',
    ) =>
      createElement(
        LabeledBand,
        { band: bandName, id, label, srLabel },
        createElement('p', null, id),
      )
    render(
      createElement(
        'div',
        null,
        band('Why', ' we exist', 'why', 'navy'),
        band('Who', ' we are', 'who', 'accent'),
        band('What', ' we believe', 'beliefs', 'light-gray'),
      ),
    )
    for (const name of ['Why we exist', 'Who we are', 'What we believe']) {
      const heading = screen.getByRole('heading', { level: 2, name })
      expect(heading.className).toContain('uppercase')
    }
  })
})

describe('the services', () => {
  // As the About page draws them
  const servicesBand = (rows: AboutContent['services']) =>
    createElement(PhotoRows, { heading: 'Services', id: 'services', rows })

  it('has an h3 for each, in order, with its day and time', () => {
    render(servicesBand(services))
    const names = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
    expect(names).toEqual(services.map((s) => s.name))
    for (const service of services) expect(screen.getByText(service.when)).toBeTruthy()
  })

  it('leaves out the day and time of a service that has none', () => {
    const { container } = render(servicesBand([{ ...services[0], when: '' }]))
    const heading = screen.getByRole('heading', { level: 3, name: 'Sunday School' })
    // Straight to its line: no empty line where the time was
    expect(heading.nextElementSibling?.textContent).toBe('One line.')
    expect(container.querySelectorAll('h3 + p')).toHaveLength(1)
  })

  it('shows one line as a paragraph and two or more as a list', () => {
    render(servicesBand(services))
    expect(screen.getByText('One line.').tagName).toBe('P')
    const lists = screen.getAllByRole('list').filter((list) => list.tagName === 'UL')
    // The rows themselves are a list, and so are the two services with several lines
    const bulleted = lists.filter((list) => list.className.includes('list-disc'))
    expect(bulleted.map((list) => within(list).getAllByRole('listitem').length)).toEqual([3, 2])
  })

  it('is the #services anchor on the About page, named by its heading', () => {
    const { container } = render(
      createElement(AboutSections, {
        content: {
          hero: { heading: 'About Our Church', photo: photo() },
          constitution: null,
          why: '',
          who: '',
          services,
          beliefs,
          cta: { heading: '', button: null },
        },
      }),
    )
    const section = container.querySelector('#services')!
    expect(section.tagName).toBe('SECTION')
    expect(section.getAttribute('aria-labelledby')).toBe('services-heading')
    expect(container.querySelector('#services-heading')!.textContent).toBe('Services')
  })
})

describe('what we believe', () => {
  const constitutionLink = () => screen.queryAllByRole('link', { name: /Constitution/ })

  it('shows the summary and a closed section for each article', () => {
    const { container } = render(createElement(BeliefsBand, { beliefs, constitution }))
    expect(screen.getByText(beliefs.summary)).toBeTruthy()
    const details = container.querySelectorAll('details')
    expect(details).toHaveLength(2)
    for (const d of details) expect(d.open).toBe(false)
    expect(container.querySelectorAll('summary')).toHaveLength(2)
  })

  it('opens a section on a click, with a paragraph for each blank-line break', () => {
    const { container } = render(createElement(BeliefsBand, { beliefs, constitution }))
    fireEvent.click(screen.getByText('The One True God'))
    const first = container.querySelector('details')!
    expect(first.open).toBe(true)
    expect(within(first).getAllByText(/paragraph\./)).toHaveLength(2)
  })

  it('is the #beliefs anchor, named by its heading', () => {
    const { container } = render(createElement(BeliefsBand, { beliefs, constitution }))
    const section = container.querySelector('#beliefs')!
    expect(section.getAttribute('aria-labelledby')).toBe('beliefs-heading')
    expect(screen.getByRole('heading', { name: 'What we believe' })).toBeTruthy()
  })

  it('links the full statement only when there is one', () => {
    const { rerender } = render(createElement(BeliefsBand, { beliefs, constitution: null }))
    expect(screen.queryByRole('link', { name: /Full Statement/ })).toBeNull()
    expect(constitutionLink()).toHaveLength(0)
    rerender(
      createElement(BeliefsBand, {
        beliefs: { ...beliefs, fullStatement: { href: '/api/media/file/s.pdf' } },
        constitution,
      }),
    )
    const statement = screen.getByRole('link', {
      name: 'Read the Full Statement (PDF) (opens in a new tab)',
    })
    expect(statement.getAttribute('href')).toBe('/api/media/file/s.pdf')
    expect(statement.getAttribute('target')).toBe('_blank')
    expect(constitutionLink()).toHaveLength(1)
  })
})

describe('the invitation', () => {
  it('has an h2 and a link', () => {
    render(
      createElement(
        CtaBand,
        { heading: 'Looking for a church community?' },
        createElement('a', { href: '/contact' }, 'Get In Touch'),
      ),
    )
    expect(
      screen.getByRole('heading', { level: 2, name: 'Looking for a church community?' }),
    ).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Get In Touch' }).getAttribute('href')).toBe('/contact')
  })
})

describe('the accordion', () => {
  it('is a details element with a summary, closed unless asked, and a click toggles it', () => {
    const { container } = render(
      createElement(
        Accordion,
        { title: 'The Trinity' },
        createElement('p', null, 'Three persons.'),
      ),
    )
    const details = container.querySelector('details')!
    // Enter and Space on a summary are the browser's own, so a click is all that can be tried here
    expect(container.querySelector('summary')).toBeTruthy()
    expect(details.open).toBe(false)
    fireEvent.click(container.querySelector('summary')!)
    expect(details.open).toBe(true)
    fireEvent.click(container.querySelector('summary')!)
    expect(details.open).toBe(false)
  })

  it('can start open', () => {
    const { container } = render(createElement(Accordion, { title: 'T', defaultOpen: true }, 'x'))
    expect(container.querySelector('details')!.open).toBe(true)
  })

  it('has a plus while closed and a minus while open, both hidden from screen readers', () => {
    const { container } = render(createElement(Accordion, { title: 'T' }, 'x'))
    const icons = [...container.querySelectorAll('summary svg')]
    expect(icons).toHaveLength(2)
    const [plus, minus] = icons.map((icon) => icon.getAttribute('class')!.split(' '))
    // Tailwind's group-open: swaps them as the details element opens
    expect(plus).toContain('group-open:hidden')
    expect(minus).toEqual(expect.arrayContaining(['hidden', 'group-open:block']))
    for (const icon of icons) expect(icon.getAttribute('aria-hidden')).toBe('true')
  })
})
