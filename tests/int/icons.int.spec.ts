import { cleanup, render } from '@testing-library/react'
import type React from 'react'
import { createElement } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import * as Icons from '@/components/Icons'

afterEach(cleanup)

// Every icon the module exports, by name
const icons = Object.entries(Icons).filter(([name]) => name.endsWith('Icon')) as [
  string,
  React.FC<Icons.IconProps>,
][]

const svgOf = (element: React.ReactElement) => {
  const { container } = render(element)
  expect(container.children).toHaveLength(1)
  return container.querySelector('svg')!
}

/** The drawing's width and height, from its viewBox */
const viewBox = (svg: SVGSVGElement) => {
  const [x, y, width, height] = svg.getAttribute('viewBox')!.split(' ').map(Number)
  expect([x, y]).toEqual([0, 0])
  return { width, height }
}

describe('the icons', () => {
  it('are all here', () => {
    expect(icons.map(([name]) => name).sort()).toEqual([
      'BulletinIcon',
      'ChevronDownIcon',
      'ChevronLeftIcon',
      'ChevronRightIcon',
      'CloseIcon',
      'DownloadArrowIcon',
      'LinkArrowIcon',
      'MenuIcon',
      'MinusIcon',
      'PlusIcon',
      'SearchIcon',
      'SkipBack15Icon',
      'SkipForward30Icon',
      'StartOverIcon',
      'ThinCloseIcon',
    ])
  })

  it.each(icons)('%s is an svg that screen readers skip, in the color of its text', (_, Icon) => {
    const svg = svgOf(createElement(Icon))
    expect(svg.tagName).toBe('svg')
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(svg.getAttribute('focusable')).toBe('false')
    expect(svg.innerHTML).toContain('currentColor')
    // No fixed colors in the drawing (the bulletin's white page and gray corner are classes)
    for (const part of [svg, ...svg.querySelectorAll('*')]) {
      for (const paint of ['fill', 'stroke']) {
        const value = part.getAttribute(paint)
        if (value !== null) expect(['none', 'currentColor']).toContain(value)
      }
    }
    // Nor ids, which would clash with a second copy on the page, or the export's leftovers
    expect(svg.querySelector('[id], [clip-path], defs, title, desc, metadata')).toBeNull()
  })

  it.each(icons)('%s is drawn at its own size, and `size` keeps its shape', (_, Icon) => {
    const drawn = svgOf(createElement(Icon))
    const { width, height } = viewBox(drawn)
    expect(Number(drawn.getAttribute('width'))).toBe(width)
    expect(Number(drawn.getAttribute('height'))).toBe(height)
    cleanup()

    const doubled = svgOf(createElement(Icon, { size: height * 2 }))
    expect(Number(doubled.getAttribute('height'))).toBe(height * 2)
    expect(Number(doubled.getAttribute('width'))).toBeCloseTo(width * 2, 2)
  })

  it('takes a class and other attributes, and a label can make one read out', () => {
    const svg = svgOf(
      createElement(Icons.SearchIcon, {
        'aria-hidden': false,
        'aria-label': 'Search',
        className: 'text-navy',
        role: 'img',
      }),
    )
    expect(svg.getAttribute('class')).toBe('shrink-0 text-navy')
    expect(svg.getAttribute('aria-hidden')).toBe('false')
    expect(svg.getAttribute('aria-label')).toBe('Search')
    expect(svg.getAttribute('role')).toBe('img')
  })

  it('keeps itself out of a Button’s own icon size', () => {
    for (const [, Icon] of icons) {
      expect(svgOf(createElement(Icon)).getAttribute('data-slot')).toBe('icon')
      cleanup()
    }
  })

  // Josh's were 28 x 28 with the bars' middles on whole pixels (14, 13): a 3px bar half-covered a
  // pixel on each side and blurred at 1x, and the arms reached 13 to 14.5 from the middle
  it.each([
    ['PlusIcon', Icons.PlusIcon, 2],
    ['MinusIcon', Icons.MinusIcon, 1],
  ] as const)('%s has crisp 3px bars, crossing in the middle of its box', (_, Icon, bars) => {
    const svg = svgOf(createElement(Icon))
    const { width, height } = viewBox(svg)
    expect(width).toBe(height)
    const path = svg.querySelector('path')!
    expect(path.getAttribute('stroke-width')).toBe('3')
    // Each bar: a move and a straight line across the whole box, through its middle
    const segments = [...path.getAttribute('d')!.matchAll(/M([\d.]+) ([\d.]+)([HV])([\d.]+)/g)]
    expect(segments).toHaveLength(bars)
    for (const [, x, y, direction, to] of segments) {
      const across = direction === 'H' ? Number(x) : Number(y)
      const middle = direction === 'H' ? Number(y) : Number(x)
      expect([across, Number(to)].sort((a, b) => a - b)).toEqual([0, width])
      expect(middle).toBe(width / 2)
      // A 3px bar centered on a half pixel covers three whole pixels (and six at 2x)
      expect(middle % 1).toBe(0.5)
    }
  })

  it('draws the bulletin’s arrow navy unless given a text color', () => {
    expect(svgOf(createElement(Icons.BulletinIcon)).getAttribute('class')).toContain('text-navy')
    cleanup()
    const white = svgOf(createElement(Icons.BulletinIcon, { className: 'text-white' }))
    expect(white.getAttribute('class')).toContain('text-white')
    expect(white.getAttribute('class')).not.toContain('text-navy')
  })
})
