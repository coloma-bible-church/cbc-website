import { expect } from 'vitest'

/**
 * A page's breadcrumb trail (src/components/Breadcrumbs), each step as [href, text]. Checks it's
 * the shared one: a list, the slashes between its steps hidden from screen readers, and no step
 * marked as the current page.
 */
export function breadcrumbTrail(markup: string): string[][] {
  const navs = [...markup.matchAll(/<nav aria-label="Breadcrumb"[^>]*>(.*?)<\/nav>/g)]
  expect(navs, 'one breadcrumb trail').toHaveLength(1)
  const list = navs[0][1]
  expect(list).toMatch(/^<ol>(<li class="inline">.*?<\/li>)+<\/ol>$/)
  expect(list).not.toContain('aria-current')
  const steps = [...list.matchAll(/<li class="inline">(.*?)<\/li>/g)].map(([, step]) => step)
  steps.forEach((step, index) => {
    const separated = step.startsWith('<span aria-hidden="true"> / </span>')
    expect(separated, `step ${index + 1}: ${step}`).toBe(index > 0)
  })
  return steps.map((step) => {
    const [, href, text] = /<a [^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/.exec(step) ?? []
    return [href, text]
  })
}

/**
 * The column an inner page's heading and body line up to (src/components/InnerPage): "narrow" or
 * "wide", once each checks that both have it
 */
export function innerPageColumn(markup: string): 'narrow' | 'wide' {
  const columns = markup.match(/\bmax-w-\[(?:48|58)rem\]/g) ?? []
  expect(columns, 'the heading’s column, then the body’s').toHaveLength(2)
  expect(columns[0]).toBe(columns[1])
  return columns[0] === 'max-w-[48rem]' ? 'narrow' : 'wide'
}
