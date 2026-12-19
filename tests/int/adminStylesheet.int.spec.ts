import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const css = readFileSync(path.resolve('src/app/(payload)/custom.scss'), 'utf8')
const payloadColors = readFileSync(
  path.resolve('node_modules/@payloadcms/ui/dist/scss/colors.scss'),
  'utf8',
)

const channel = (v: number) => {
  const s = v / 255
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}
const luminance = (rgb: number[]) =>
  0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2])
const contrastOnWhite = (rgb: number[]) => 1.05 / (luminance(rgb) + 0.05)
const baseColor = (name: string) => {
  const m = payloadColors.match(
    new RegExp(`--color-${name}:\\s*rgb\\((\\d+),\\s*(\\d+),\\s*(\\d+)\\)`),
  )
  if (!m) throw new Error(`Payload no longer defines --color-${name}`)
  return [Number(m[1]), Number(m[2]), Number(m[3])]
}

describe('admin stylesheet accessibility rules', () => {
  it('gives the light theme gray text tokens at least 4.5:1 on white', () => {
    expect(css).toMatch(/--theme-elevation-400:\s*var\(--color-base-600\)/)
    expect(css).toMatch(/--theme-elevation-500:\s*var\(--color-base-650\)/)
    expect(contrastOnWhite(baseColor('base-600'))).toBeGreaterThanOrEqual(4.5)
    expect(contrastOnWhite(baseColor('base-650'))).toBeGreaterThanOrEqual(4.5)
  })

  it.each([
    '.search-filter__input:focus-visible',
    '.drawer__close:focus-visible',
    '.react-datepicker :focus-visible',
    '.recent-activity a:focus-visible',
  ])('draws a focus outline on %s', (selector) => {
    expect(css).toContain(selector)
  })

  it.each([
    '.sort-column__asc',
    '.array-actions__button',
    '.multi-value-remove',
    '.clear-indicator',
  ])('makes %s a 24px target', (selector) => {
    expect(css).toContain(selector)
    expect(css).toMatch(/min-height:\s*24px/)
    expect(css).toMatch(/min-width:\s*24px/)
  })

  it('covers forced colors, reflow, reduced motion and the version diff', () => {
    expect(css).toContain('@media (forced-colors: active)')
    expect(css).toContain('.paginator__page--is-current')
    expect(css).toContain('.doc-controls__meta')
    expect(css).toMatch(
      /\.payload-settings:before,\s*\.payload-settings:after\s*\{\s*width:\s*calc\(100% \+ 2 \* var\(--gutter-h\)\)/,
    )
    expect(css).toMatch(/\.rs__input\s*\{[^}]*min-width:\s*24px/)
    expect(css).toContain('@media (prefers-reduced-motion: reduce)')
    expect(css).toMatch(/\[data-match-type='create'\]\s*\{\s*text-decoration:\s*underline/)
    expect(css).toMatch(/\[data-match-type='delete'\]\s*\{\s*text-decoration:\s*line-through/)
  })
})
