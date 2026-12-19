import { cleanup, render, screen } from '@testing-library/react'
import type { Payload, TypedUser } from 'payload'
import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { RecentActivity } from '@/activity/RecentActivity'
import { AdminIcon, AdminLogo } from '@/components/AdminBranding'
import BeforeLogin from '@/components/BeforeLogin'
import { DashboardShortcuts } from '@/components/DashboardShortcuts'
import { VoiceCheck } from '@/components/VoiceCheck'
import { SITE_NAME } from '@/utilities/siteName'

// Signed in with the Admin role, which edits sermons and their recordings
const user = { id: 1, roles: ['admin'], collection: 'users' } as unknown as TypedUser

// The admin around VoiceCheck, with just enough of Payload's pieces
vi.mock('@payloadcms/ui', async () => {
  const { createElement: h } = await import('react')
  return {
    useAuth: () => ({ user }),
    useConfig: () => ({
      config: { routes: { admin: '/admin', api: '/api' }, serverURL: 'https://example.test' },
    }),
    Button: ({ children }: { children?: ReactNode }) => h('button', { type: 'button' }, children),
  }
})

// Enough of Payload for the dashboard's server components: an activity log with nothing in it
const payload = {
  config: { routes: { admin: '/admin' }, globals: [] },
  find: async () => ({ docs: [] }),
  logger: { warn: vi.fn() },
} as unknown as Payload

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('the sign-in page', () => {
  it('has an h1 naming the website and what signing in is for', () => {
    render(createElement(BeforeLogin))
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Coloma Bible Church website — sign in to update sermons, pages and the church’s details.',
    )
  })
})

describe('the church’s mark and logo in the admin', () => {
  // Each theme shows one copy and hides the other, so each copy's alt text is the same
  const alts = () =>
    Array.from(document.querySelectorAll('img')).map((img) => [img.className, img.alt])

  it('name the start of the page trail for where it goes, the dashboard, in either theme', () => {
    render(createElement('a', { href: '/admin' }, createElement(AdminIcon)))
    expect(alts()).toEqual([
      ['cbc-admin-icon__navy', 'Dashboard'],
      ['cbc-admin-icon__white', 'Dashboard'],
    ])
  })

  it('name the church on the sign-in page, in either theme', () => {
    render(createElement(AdminLogo))
    expect(alts()).toEqual([
      ['cbc-admin-logo__navy', SITE_NAME],
      ['cbc-admin-logo__white', SITE_NAME],
    ])
  })
})

describe('the dashboard’s panels', () => {
  // Under the page's h1, so screen readers' list of headings shows them as its parts
  it('have second-level headings', async () => {
    const activity = renderToStaticMarkup((await RecentActivity({ payload, user }))!)
    expect(activity).toContain('<h2 class="recent-activity__heading">Recent activity</h2>')
    const shortcuts = renderToStaticMarkup(DashboardShortcuts({ payload, user })!)
    expect(shortcuts).toContain('<h2 class="dashboard-shortcuts__heading">Common tasks</h2>')
    expect(activity + shortcuts).not.toMatch(/<h[13-6]/)
  })

  it('include the speaker check’s, when it has sermons to list', async () => {
    const mismatch = {
      id: 5,
      title: 'The Good Shepherd',
      date: '2026-11-01T15:00:00.000Z',
      recording: '9',
      speakerId: '2',
      speaker: 'Ann Smith',
      soundsLike: 'Bob Jones',
      score: 0.9,
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ mismatches: [mismatch] })),
    )
    render(createElement(VoiceCheck))
    expect(await screen.findByRole('heading', { level: 2, name: 'Speaker check' })).toBeTruthy()
  })
})
