// The label on each row of a list in the admin (src/components/RowLabel), and the lists that use
// it: one component, named one way, for every list whose rows are labeled by their own words
import { cleanup, render } from '@testing-library/react'
import type { Field } from 'payload'
import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { AboutPage } from '@/AboutPage/config'
import { PAGE_BLOCKS } from '@/blocks'
import { RowLabel } from '@/components/RowLabel'
import { ROW_LABEL_PATH, type RowLabelOptions } from '@/components/RowLabel/config'
import { Header } from '@/Header/config'
import { HomePage } from '@/HomePage/config'
import { SiteSettings } from '@/SiteSettings/config'

// The row the label is for, as Payload's array field hands it over (rowNumber counts from 0)
const row = vi.hoisted(() => ({ data: {} as unknown, rowNumber: undefined as number | undefined }))
vi.mock('@payloadcms/ui', () => ({ useRowLabel: () => ({ ...row, path: 'list.0' }) }))

const label = (options: RowLabelOptions, data: unknown, rowNumber?: number): string | null => {
  row.data = data
  row.rowNumber = rowNumber
  const { container } = render(createElement(RowLabel, options))
  const text = container.textContent
  cleanup()
  return text
}

describe('a list’s row label', () => {
  afterEach(cleanup)

  it('is the row’s own words, or its noun and number until it has some', () => {
    const point = { from: 'text', noun: 'Point' }
    expect(label(point, { text: 'Friendly people' }, 2)).toBe('Friendly people')
    expect(label(point, { text: '' }, 2)).toBe('Point 3')
    expect(label(point, {}, 0)).toBe('Point 1')
    // Spaces alone are no words
    expect(label(point, { text: '   ' }, 1)).toBe('Point 2')
    expect(label(point, { text: '  Coffee  ' }, 1)).toBe('Coffee')
  })

  it('keeps the number in front of the words when numbered', () => {
    const button = { from: 'label', noun: 'Button', numbered: true }
    expect(label(button, { label: 'Plan a Visit' }, 0)).toBe('Button 1: Plan a Visit')
    expect(label(button, { label: null }, 1)).toBe('Button 2')
  })

  it('reads words from a field in a group', () => {
    const link = { from: 'link.label', noun: 'Link', numbered: true }
    expect(label(link, { link: { label: 'Sermons', url: '/sermons' } }, 1)).toBe('Link 2: Sermons')
    expect(label(link, { link: null }, 1)).toBe('Link 2')
    expect(label(link, { link: 'not a group' }, 3)).toBe('Link 4')
  })

  it('leaves the number out when the row has none', () => {
    expect(label({ from: 'title', noun: 'Question' }, {}, undefined)).toBe('Question')
    expect(
      label({ from: 'label', noun: 'Button', numbered: true }, { label: 'Give' }, undefined),
    ).toBe('Button: Give')
    expect(label({ from: 'title', noun: 'Question' }, undefined, undefined)).toBe('Question')
  })

  it('shows words that aren’t text only as the noun and number', () => {
    expect(label({ from: 'heading', noun: 'Row' }, { heading: 42 }, 0)).toBe('Row 1')
  })
})

type Labeled = { path: string; options: unknown; field: Field & { type: 'array' } }

/** Every list in these fields, with what labels its rows */
function rowLabelsIn(fields: Field[], prefix = ''): Labeled[] {
  return fields.flatMap((field): Labeled[] => {
    const path = 'name' in field && field.name ? `${prefix}${field.name}` : prefix.slice(0, -1)
    const inner = (children: Field[], at: string) => rowLabelsIn(children, at ? `${at}.` : '')
    if (field.type === 'tabs') {
      return field.tabs.flatMap((tab) =>
        inner(tab.fields, 'name' in tab && tab.name ? `${prefix}${tab.name}` : prefix.slice(0, -1)),
      )
    }
    if (field.type === 'array') {
      const component = field.admin?.components?.RowLabel
      const own: Labeled[] = component ? [{ path, options: component, field }] : []
      return [...own, ...inner(field.fields, path)]
    }
    if ('fields' in field) return inner(field.fields, 'name' in field ? path : prefix.slice(0, -1))
    return []
  })
}

/** The field at a dotted path among a row's fields, through its groups */
function fieldAt(fields: Field[], path: string): Field | undefined {
  const [name, ...rest] = path.split('.')
  for (const field of fields) {
    if ('name' in field && field.name === name) {
      if (rest.length === 0) return field
      return 'fields' in field ? fieldAt(field.fields, rest.join('.')) : undefined
    }
    // Rows and collapsibles have no name of their own
    if (!('name' in field) && 'fields' in field) {
      const found = fieldAt(field.fields, path)
      if (found) return found
    }
  }
  return undefined
}

const lists = {
  home: rowLabelsIn(HomePage.fields),
  header: rowLabelsIn(Header.fields),
  about: rowLabelsIn(AboutPage.fields),
  siteSettings: rowLabelsIn(SiteSettings.fields),
  ...Object.fromEntries(PAGE_BLOCKS.map((block) => [block.slug, rowLabelsIn(block.fields)])),
}

describe('the lists’ row labels', () => {
  it('use the one shared label, named one way', () => {
    const shared = Object.entries(lists).flatMap(([where, labeled]) =>
      labeled
        .filter(({ options }) => typeof options === 'object' && options !== null)
        .filter(({ options }) => (options as { path?: string }).path === ROW_LABEL_PATH)
        .map(({ path, options }) => [
          `${where}.${path}`,
          (options as { clientProps: RowLabelOptions }).clientProps,
        ]),
    )
    expect(Object.fromEntries(shared)).toEqual({
      'home.hero.buttons': { from: 'label', noun: 'Button', numbered: true },
      'home.whatToExpect.items': { from: 'text', noun: 'Point' },
      'header.navItems': { from: 'link.label', noun: 'Link', numbered: true },
      'about.services.lines': { from: 'text', noun: 'Line' },
      'about.beliefs.articles': { from: 'title', noun: 'Section' },
      'photoAndText.buttons': { from: 'label', noun: 'Button', numbered: true },
      'photoRows.rows': { from: 'heading', noun: 'Row' },
      'photoRows.rows.lines': { from: 'text', noun: 'Line' },
      'questions.items': { from: 'title', noun: 'Question' },
    })
  })

  it('leave only the services’ labels, with their day and time, to their own components', () => {
    const others = Object.entries(lists).flatMap(([where, labeled]) =>
      labeled
        .filter(({ options }) => typeof options === 'string')
        .map(({ path, options }) => [`${where}.${path}`, options]),
    )
    expect(Object.fromEntries(others)).toEqual({
      'about.services': '@/AboutPage/CalendarServiceAdmin#CalendarServiceRowLabel',
      'siteSettings.serviceTimes': '@/SiteSettings/RowLabel#ServiceRowLabel',
    })
  })

  it('read a text field of the row, and call a row what the list calls one', () => {
    for (const labeled of Object.values(lists).flat()) {
      const options = labeled.options as { path?: string; clientProps?: RowLabelOptions }
      if (options.path !== ROW_LABEL_PATH) continue
      const { from, noun } = options.clientProps!
      const source = fieldAt(labeled.field.fields, from)
      expect(source?.type, `${labeled.path}: ${from}`).toMatch(/^(text|textarea)$/)
      expect(noun, labeled.path).toBe(labeled.field.labels?.singular)
    }
  })
})
