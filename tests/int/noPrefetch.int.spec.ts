import { cleanup, render, screen } from '@testing-library/react'
import { createElement, createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

// What Next.js' Link and Form were given, rendered as a plain link and form: their prefetching
// only shows in a production build, so these check what the site asks of them
const given = vi.hoisted(() => ({
  link: [] as Record<string, unknown>[],
  form: [] as Record<string, unknown>[],
}))
vi.mock('next/link', async () => {
  const { createElement } = await import('react')
  return {
    default: (props: Record<string, unknown>) => {
      given.link.push(props)
      const { prefetch: _prefetch, scroll: _scroll, ...anchor } = props
      return createElement('a', anchor)
    },
  }
})
vi.mock('next/form', async () => {
  const { createElement } = await import('react')
  return {
    default: (props: Record<string, unknown>) => {
      given.form.push(props)
      const { prefetch: _prefetch, ...form } = props
      return createElement('form', form)
    },
  }
})
// The search form navigates with Next.js' router, which isn't running here
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))

const link = (props: Record<string, unknown>) =>
  import('@/components/Link').then(({ default: Link }) =>
    render(createElement(Link, { href: '/about', ...props }, 'About')),
  )
const lastLink = () => given.link.at(-1)

describe('links and forms don’t prefetch', () => {
  afterEach(() => {
    cleanup()
    given.link.length = 0
    given.form.length = 0
  })

  it('the site’s Link turns prefetching off unless a link asks for it', async () => {
    await link({})
    expect(lastLink()).toMatchObject({ href: '/about', prefetch: false })

    for (const prefetch of [true, null, 'auto'] as const) {
      await link({ prefetch })
      expect(lastLink()).toMatchObject({ prefetch })
    }
  })

  it('the site’s Link passes on everything else, its ref included', async () => {
    const ref = createRef<HTMLAnchorElement>()
    await link({ className: 'underline', 'aria-label': 'About us', ref, scroll: false })
    const anchor = screen.getByRole('link', { name: 'About us' })
    expect(anchor.getAttribute('href')).toBe('/about')
    expect(anchor.className).toBe('underline')
    expect(anchor.textContent).toBe('About')
    expect(ref.current).toBe(anchor)
    expect(lastLink()).toMatchObject({ scroll: false })
  })

  it('the sermon and site search forms don’t prefetch their page', async () => {
    const { SearchForm } = await import('@/components/Sermons/SearchForm')
    const { SiteSearchForm } = await import('@/components/SiteSearch/SiteSearchForm')
    render(createElement(SearchForm, { action: '/sermons', 'aria-label': 'Search sermons' }))
    render(createElement(SiteSearchForm))
    expect(given.form).toHaveLength(2)
    expect(given.form).toEqual([
      expect.objectContaining({ action: '/sermons', prefetch: false }),
      expect.objectContaining({ action: '/search', prefetch: false }),
    ])
  })
})
