// Finishing a Log out that the server didn't answer (src/components/FinishSignOut). What Payload
// does before and after it is tests/e2e/admin.e2e.spec.ts's job.
import { act, cleanup, render } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FinishSignOut, KEEP_TRYING_MS, SignedOut } from '@/components/FinishSignOut'

const admin = vi.hoisted(() => ({
  pathname: '/admin',
  fetchFullUser: vi.fn(async () => null),
  error: vi.fn(),
}))
vi.mock('next/navigation', () => ({ usePathname: () => admin.pathname }))
vi.mock('@payloadcms/ui', () => ({
  LoadingOverlay: ({ loadingText }: { loadingText: string }) => loadingText,
  toast: { error: admin.error },
  useAuth: () => ({ fetchFullUser: admin.fetchFullUser }),
}))

const replace = vi.fn()
/** Requests to log out; and who the server says is signed in */
const logOut = vi.fn<() => Promise<number>>()
let signedIn: object | null
const request = async (path: string, { method }: RequestInit) => {
  const post = path === '/api/users/logout' && method === 'POST'
  if (!post && path !== '/api/users/me') throw new Error(`Unexpected request: ${method} ${path}`)
  const status = post ? await logOut() : 200
  return { ok: status === 200, json: async () => (post ? { message: '' } : { user: signedIn }) }
}

let view: ReturnType<typeof render> | undefined
/** Goes to an address in the admin, with what the server put on the page */
const goTo = async (pathname: string, page: React.ReactNode = 'The page') => {
  admin.pathname = pathname
  const tree = createElement(FinishSignOut, null, page)
  await act(async () => {
    if (view) view.rerender(tree)
    else view = render(tree)
  })
}
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const text = () => view?.container.textContent

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', request)
  signedIn = { id: 1 }
  vi.stubGlobal('location', { replace })
})
afterEach(() => {
  cleanup()
  view = undefined
  sessionStorage.clear()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('a Log out the server didn’t answer', () => {
  it('is asked for again until it works, when the admin comes back instead of the sign-in form', async () => {
    logOut.mockResolvedValueOnce(503)
    logOut.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    logOut.mockResolvedValueOnce(200)
    await goTo('/admin/logout')
    await goTo('/admin/login')
    expect(logOut).not.toHaveBeenCalled()

    await goTo('/admin')
    expect(text()).toBe('Logging out...')
    await pass(10_000)
    expect(logOut).toHaveBeenCalledTimes(3)
    expect(replace).toHaveBeenCalledExactlyOnceWith('/admin/login')
    expect(admin.error).not.toHaveBeenCalled()
  })

  it('goes to the sign-in form when the first request got there after all', async () => {
    logOut.mockResolvedValue(400)
    signedIn = null
    await goTo('/admin/logout')
    await goTo('/admin/collections/sermons')
    await pass(0)
    expect(logOut).toHaveBeenCalledOnce()
    expect(replace).toHaveBeenCalledExactlyOnceWith('/admin/login')
  })

  it('leaves the sign-in form alone, when Payload gets there first', async () => {
    logOut.mockReturnValue(new Promise(() => {}))
    await goTo('/admin/logout')
    // The Back button, while Payload is still logging out
    await goTo('/admin')
    expect(text()).toBe('Logging out...')
    await goTo('/admin/login', ['The sign-in form', createElement(SignedOut, { key: 'out' })])
    expect(text()).toBe('The sign-in form')
    // And the page is there again after signing back in
    await goTo('/admin')
    expect(text()).toBe('The page')
  })

  it.each([503, 400])('is given up after a minute of %i, saying so', async (status) => {
    logOut.mockResolvedValue(status)
    await goTo('/admin/logout')
    await goTo('/admin')
    await pass(KEEP_TRYING_MS + 5_000)
    expect(replace).not.toHaveBeenCalled()
    expect(admin.fetchFullUser).toHaveBeenCalledOnce()
    expect(admin.error.mock.calls[0]?.[0]).toMatch(/still signed in/)
    expect(text()).toBe('The page')

    const asked = logOut.mock.calls.length
    await goTo('/admin/account')
    await pass(KEEP_TRYING_MS)
    expect(logOut).toHaveBeenCalledTimes(asked)
  })
})

describe('nobody is logged out', () => {
  it('who only opens admin pages', async () => {
    await goTo('/admin')
    await goTo('/admin/logout-inactivity')
    await goTo('/admin/account')
    expect(logOut).not.toHaveBeenCalled()
  })

  it('who signs in again after the sign-in form came', async () => {
    await goTo('/admin/logout')
    await goTo('/admin/login', createElement(SignedOut))
    await goTo('/admin')
    expect(logOut).not.toHaveBeenCalled()
  })

  it('who comes in through a password-reset link', async () => {
    await goTo('/admin/logout')
    await goTo('/admin/reset/a-token')
    await goTo('/admin')
    expect(logOut).not.toHaveBeenCalled()
  })

  it('by a Log out from more than a minute ago', async () => {
    await goTo('/admin/logout')
    await pass(KEEP_TRYING_MS + 1)
    await goTo('/admin')
    expect(logOut).not.toHaveBeenCalled()
  })
})
