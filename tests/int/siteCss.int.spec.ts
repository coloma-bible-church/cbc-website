import { cleanup, render, screen } from '@testing-library/react'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import postcss, { type AtRule, type Rule } from 'postcss'
import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { Logo } from '@/components/Logo/Logo'
import { HeaderClient } from '@/Header/Component.client'

// The header asks Next.js' router which page it's on, and the router isn't running here
vi.mock('next/navigation', () => ({ usePathname: () => '/' }))

afterEach(cleanup)

const root = process.cwd()
const css = readFileSync(path.join(root, 'src/app/(frontend)/globals.css'), 'utf8')
const sheet = postcss.parse(css)

/** Every rule for a selector, with the at-rules it's in (outermost first) and where it starts */
function rulesFor(selector: string) {
  const found: { within: string[]; decls: Record<string, string>; at: number }[] = []
  sheet.walkRules((rule: Rule) => {
    if (!rule.selectors.includes(selector)) return
    const within: string[] = []
    for (let parent = rule.parent; parent && parent.type === 'atrule'; parent = parent.parent) {
      const at = parent as AtRule
      within.unshift(`@${at.name} ${at.params}`.trim())
    }
    const decls: Record<string, string> = {}
    rule.walkDecls((decl) => {
      decls[decl.prop] = decl.value
    })
    found.push({ within, decls, at: rule.source?.start?.offset ?? -1 })
  })
  return found
}

/** The declarations of a selector's rules in exactly these at-rules ([] for none), later ones last */
const declsIn = (selector: string, within: string[]) => {
  const rules = rulesFor(selector).filter((rule) => rule.within.join(' ') === within.join(' '))
  return rules.length ? Object.assign({}, ...rules.map((rule) => rule.decls)) : undefined
}

/** Every .ts and .tsx file under a folder, and its folders' */
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) return sources(file)
    return /\.tsx?$/.test(entry.name) ? [file] : []
  })
}

type RGB = [number, number, number]

const hex = (value: string): RGB => {
  const digits = value.replace('#', '')
  return [0, 2, 4].map((at) => parseInt(digits.slice(at, at + 2), 16)) as RGB
}

/** WCAG's relative luminance and contrast ratio */
const luminance = (rgb: RGB) => {
  const [r, g, b] = rgb.map((value) => {
    const c = value / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: RGB, b: RGB) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

/** A color at some opacity, over a background */
const over = (color: RGB, opacity: number, background: RGB) =>
  color.map((value, index) => value * opacity + background[index] * (1 - opacity)) as RGB

/** A color token's value, from the @theme block */
const token = (name: string) => {
  const value = css.match(new RegExp(`${name}: (#[0-9a-f]{6});`, 'i'))?.[1]
  if (!value) throw new Error(`No ${name} in globals.css`)
  return hex(value)
}

describe('the sticky header', () => {
  // Shift+Tab up a page scrolled the link or button the keyboard went to just far enough to be on
  // screen, which was under the header (80px tall on a phone, 112px on a wide screen), out of sight
  it('keeps whatever the keyboard goes to, and wherever an #anchor lands, clear of it', () => {
    expect(declsIn('html', ['@layer base'])?.['scroll-padding-top']).toBe(
      'calc(var(--header-height) + 0.5rem)',
    )
    // The header's height, on a phone and from the lg breakpoint (1024px)
    expect(declsIn(':root', [])?.['--header-height']).toBe('5rem')
    expect(declsIn(':root', ['@media (width >= 64rem)'])?.['--header-height']).toBe('7rem')
  })

  // Chrome lined up a box taller than the window below the header, the Contact page's map on a
  // laptop or the footer's on a phone on its side, by its bottom edge, with its top under the header
  it('says how tall a box can be and still come into view whole below it, outline and all', () => {
    const rem = (value: string | undefined, pattern: RegExp) => Number(value?.match(pattern)?.[1])
    const padding = rem(
      declsIn('html', ['@layer base'])?.['scroll-padding-top'],
      /^calc\(var\(--header-height\) \+ ([\d.]+)rem\)$/,
    )
    const room = rem(
      declsIn(':root', [])?.['--below-header-height'],
      /^calc\(100svh - var\(--header-height\) - ([\d.]+)rem\)$/,
    )
    // The focus outline, and how far out it's drawn
    const outline = declsIn(':focus-visible', ['@layer base'])
    const ring =
      (parseFloat(outline?.outline ?? '') + parseFloat(outline?.['outline-offset'] ?? '')) / 16
    expect(ring).toBeGreaterThan(0)
    // Room for the scroll padding at the top, and the outline at the bottom
    expect(room).toBeGreaterThanOrEqual(padding + ring)
    // The utility a box uses (max-h-below-header)
    expect(css).toMatch(/--spacing-below-header: var\(--below-header-height\);/)
  })

  it('stays at the top of the window, the height the scroll padding clears', () => {
    render(createElement(HeaderClient, { links: [] }))
    const header = screen.getByRole('banner')
    expect(header.classList).toContain('site-header')
    expect(header.classList).toContain('sticky')
    expect(header.classList).toContain('top-0')
    // 80px on a phone: 8px above and below the 64px row
    expect(header.classList).toContain('py-2')
    expect(header.querySelector('.h-16')).toBeTruthy()
    expect(header.classList).toContain('lg:h-header')
  })

  // A scroll margin for the header as well adds to the scroll padding, so an anchor landed a whole
  // header lower than it should, with a gap above it
  it('has no scroll margin added on top of the padding', () => {
    // The sermon page's #listen still has one (scroll-mt-header), and can lose it too
    const known = new Set(['src/app/(frontend)/sermons/[slug]/page.tsx'])
    const margin =
      /(?<![\w-])scroll-m[ty]?-|scroll-margin(-top|-block)?\s*:|scrollMargin(Top|Block)?\b/
    const found = sources(path.join(root, 'src'))
      .map((file) => path.relative(root, file).split(path.sep).join('/'))
      .filter((file) => !known.has(file) && margin.test(readFileSync(file, 'utf8')))
    expect(found).toEqual([])
    expect(css).not.toMatch(/scroll-margin(-top|-block)?\s*:/)
  })
})

describe('the header in high contrast mode', () => {
  const overlay = ":root:has([data-header-overlay]) .site-header[data-scrolled='false']"
  const forced = ['@media (forced-colors: active)']
  const forcedDark = ['@media (forced-colors: active) and (prefers-color-scheme: dark)']

  // The theme draws the links in its own colors but leaves the logo, an image, as it is: the navy
  // one was lost on a black theme, and the white one, over a hero, on a white theme
  it('has the theme’s background, with the navy logo on a light theme', () => {
    for (const selector of ['.site-header', overlay]) {
      expect(declsIn(selector, forced), selector).toMatchObject({
        background: 'Canvas',
        '--header-white-logo': '0',
      })
    }
  })

  it('has the white logo on a dark theme', () => {
    for (const selector of ['.site-header', overlay]) {
      expect(declsIn(selector, forcedDark)?.['--header-white-logo'], selector).toBe('1')
    }
  })

  // The theme takes away the pill's shadow, so the page's text was cut off at an edge nobody could see
  it('has a line under it, where the pill’s shadow was', () => {
    expect(declsIn('.site-header', forced)?.['border-bottom']).toBe('1px solid CanvasText')
  })

  // The hero's rule, which sets the white logo, has the same weight, so the later one wins
  it('comes after the hero’s rule, so it wins over a hero', () => {
    const hero = rulesFor(overlay).find((rule) => rule.within.length === 0)
    expect(hero?.decls['--header-white-logo']).toBe('1')
    for (const within of [forced, forcedDark]) {
      const rule = rulesFor(overlay).find((each) => each.within.join(' ') === within.join(' '))
      expect(rule?.at).toBeGreaterThan(hero?.at ?? Infinity)
    }
  })

  it('shows one logo or the other by that setting', () => {
    render(createElement(HeaderClient, { links: [] }))
    const [navy, white] = Array.from(screen.getByRole('banner').querySelectorAll('img'))
    expect(navy.getAttribute('src')).toBe('/logo/cbc-logo-navy.svg')
    expect(navy.classList).toContain('opacity-[calc(1_-_var(--header-white-logo))]')
    expect(white.getAttribute('src')).toBe('/logo/cbc-logo-white.svg')
    expect(white.classList).toContain('opacity-[var(--header-white-logo)]')
  })
})

describe('a logo on its own in high contrast mode', () => {
  const forced = ['@media (forced-colors: active)']
  const forcedDark = ['@media (forced-colors: active) and (prefers-color-scheme: dark)']

  // The phone menu's white logo was lost on a white theme, and the footer's navy one on a black
  // theme; neither has another logo to swap to, as the header's has
  it('is drawn black on a light theme and white on a dark one', () => {
    expect(declsIn("img[data-logo='white']", forced)?.filter).toBe('brightness(0)')
    expect(declsIn("img[data-logo='white']", forcedDark)?.filter).toBe('none')
    expect(declsIn("img[data-logo='navy']", forcedDark)?.filter).toBe('brightness(0) invert(1)')
    expect(declsIn("img[data-logo='navy']", forced)).toBeUndefined()
  })

  it('says which logo it is', () => {
    for (const variant of ['navy', 'white'] as const) {
      const { container } = render(createElement(Logo, { variant }))
      expect(container.querySelector('img')?.getAttribute('data-logo')).toBe(variant)
      cleanup()
    }
  })
})

describe('the seek slider’s track', () => {
  // At 25% the track was 1.6:1 on the player's white and 2.2:1 on the navy bar, too faint to see
  // where it ends; a control's parts need 3:1 against what's next to them
  it('is at least 3:1 on each background the slider is on', () => {
    const track = declsIn('.seek-slider', [])?.['--track']
    const share = Number(
      track?.match(/^color-mix\(in srgb, currentColor (\d+)%, transparent\)$/)?.[1],
    )
    expect(share).toBeGreaterThan(0)
    const navy = token('--color-navy')
    const white = hex('#ffffff')
    const offWhite = token('--color-off-white')
    // Navy on the sermon page's white player, and on the page's off-white; white on the navy bar
    for (const [text, background] of [
      [navy, white],
      [navy, offWhite],
      [white, navy],
    ]) {
      expect(contrast(over(text, share / 100, background), background)).toBeGreaterThanOrEqual(3)
    }
  })
})
