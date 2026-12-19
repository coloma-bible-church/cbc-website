// @vitest-environment node
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

// The site's layout, rendered without a request: draft mode is what each test sets
const draft = vi.hoisted(() => ({ isEnabled: false }))
vi.mock('next/headers', () => ({ draftMode: async () => draft }))
// Next.js' compiler fills these in
vi.mock('next/font/google', () => ({
  Manrope: () => ({ variable: 'font-manrope' }),
  Poppins: () => ({ variable: 'font-poppins' }),
}))
// The admin bar as what it was given; the rest of the layout reads Payload, or plays sermons
vi.mock('@/components/AdminBar', () => ({
  AdminBar: ({ adminBarProps }: { adminBarProps?: object }) =>
    createElement('div', { 'data-admin-bar': JSON.stringify(adminBarProps) }),
}))
vi.mock('@/Header/Component', () => ({ Header: () => null }))
vi.mock('@/Footer/Component', () => ({ Footer: () => null }))
vi.mock('@/components/Sermons/NowPlaying', () => ({ NowPlaying: () => null }))

async function page(isEnabled: boolean): Promise<string> {
  draft.isEnabled = isEnabled
  const { default: RootLayout } = await import('@/app/(frontend)/layout')
  return renderToStaticMarkup(await RootLayout({ children: createElement('p', null, 'A page') }))
}

// The admin bar asks the server who's signed in (/api/users/me) on every page it's on
describe('the admin bar', () => {
  it('isn’t on the site’s pages, for visitors and editors alike', async () => {
    const markup = await page(false)
    expect(markup).toContain('<p>A page</p>')
    expect(markup).not.toContain('data-admin-bar')
  })

  it('is there while previewing drafts, to leave the preview', async () => {
    const markup = await page(true)
    expect(markup).toContain('<p>A page</p>')
    expect(markup).toContain('data-admin-bar="{&quot;preview&quot;:true}"')
  })
})
