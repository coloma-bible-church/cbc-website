import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PostToGroupMe } from '@/collections/GroupMePosts/PostToGroupMe'
import { CONFIRM_MODAL, PostToGroupMeForm } from '@/collections/GroupMePosts/PostToGroupMeForm'
import { splitAnnouncement } from '@/groupme/split'

// The admin around the form: Payload's modals, with just enough of its elements to click through
const admin = vi.hoisted(() => {
  const open = new Set<string>()
  const listeners = new Set<() => void>()
  const changed = () => listeners.forEach((listener) => listener())
  return {
    open,
    listeners,
    openModal: (slug: string) => (open.add(slug), changed()),
    closeModal: (slug: string) => (open.delete(slug), changed()),
    refresh: () => {},
  }
})
vi.mock('@payloadcms/ui', async () => {
  const { createElement, useSyncExternalStore } = await import('react')
  const useModal = () => {
    useSyncExternalStore(
      (listener) => (admin.listeners.add(listener), () => admin.listeners.delete(listener)),
      () => admin.open.size,
    )
    return { ...admin, isModalOpen: (slug: string) => admin.open.has(slug) }
  }
  type Props = { children?: ReactNode; disabled?: boolean; onClick?: () => void }
  return {
    useModal,
    useConfig: () => ({ config: { routes: { api: '/api' }, serverURL: 'https://example.test' } }),
    Banner: ({ children }: Props) => createElement('div', null, children),
    Gutter: ({ children }: Props) => createElement('div', null, children),
    Button: ({ children, disabled, onClick }: Props) =>
      createElement('button', { disabled, onClick, type: 'button' }, children),
    ConfirmationModal: (props: {
      body: ReactNode
      confirmLabel: string
      heading: string
      modalSlug: string
      onConfirm: () => Promise<void>
    }) =>
      useModal().isModalOpen(props.modalSlug)
        ? createElement(
            'div',
            { role: 'dialog', 'aria-label': props.heading },
            props.body,
            createElement(
              'button',
              {
                onClick: async () => {
                  await props.onConfirm()
                  admin.closeModal(props.modalSlug)
                },
              },
              props.confirmLabel,
            ),
          )
        : null,
  }
})
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: admin.refresh }) }))

// Two paragraphs too long for one message
const LONG = [`Picnic. ${'Bring a dish. '.repeat(45)}`, `Games. ${'All welcome. '.repeat(45)}`]
  .map((p) => p.trim())
  .join('\n\n')

describe('the Post to GroupMe form', () => {
  const website = vi.fn<typeof fetch>()

  beforeEach(() => {
    vi.stubGlobal('fetch', website)
    vi.spyOn(admin, 'refresh')
    admin.open.clear()
  })

  afterEach(() => {
    cleanup()
    website.mockReset()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  const write = (text: string) =>
    fireEvent.change(screen.getByLabelText('Announcement'), { target: { value: text } })
  const postButton = () => screen.getByRole('button', { name: 'Post to GroupMe…' })

  it('previews the messages an announcement will go out as', () => {
    render(createElement(PostToGroupMeForm, { configured: true }))
    // Nothing to post or preview yet
    expect((postButton() as HTMLButtonElement).disabled).toBe(true)
    expect(screen.queryByRole('list')).toBeNull()

    write(LONG)
    const parts = splitAnnouncement(LONG)
    expect(parts).toHaveLength(2)
    expect(screen.getByRole('heading', { name: 'Goes out as 2 messages' })).toBeTruthy()
    const items = screen.getAllByRole('listitem')
    expect(items.map((item) => item.textContent)).toEqual(
      parts.map((part, i) => `${part}Message ${i + 1} of 2, ${part.length} characters`),
    )
    expect(
      screen.getByText(`${LONG.length.toLocaleString('en-US')} of 5,000 characters`),
    ).toBeTruthy()
    expect((postButton() as HTMLButtonElement).disabled).toBe(false)
  })

  it('posts only once the editor confirms, then clears the form and shows how it went', async () => {
    render(createElement(PostToGroupMeForm, { configured: true }))
    write(LONG)
    fireEvent.click(postButton())
    expect(website).not.toHaveBeenCalled()
    const dialog = screen.getByRole('dialog', { name: 'Post to GroupMe?' })
    expect(dialog.textContent).toContain(
      'Everyone in the church’s GroupMe group will see this, as 2 messages.',
    )

    website.mockResolvedValue(Response.json({ message: 'Posted to GroupMe as 2 messages.' }))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Post' })))

    expect(website).toHaveBeenCalledTimes(1)
    const [url, init] = website.mock.calls[0]
    expect(url).toBe('https://example.test/api/groupme-posts/post')
    expect(init).toMatchObject({ method: 'POST', credentials: 'include' })
    // Only the text: the website knows which bot to post as
    expect(JSON.parse(String(init?.body))).toEqual({ text: LONG })

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('status').textContent).toBe('Posted to GroupMe as 2 messages.')
    expect((screen.getByLabelText('Announcement') as HTMLTextAreaElement).value).toBe('')
    expect(admin.refresh).toHaveBeenCalled()
  })

  it('shows the website’s error and keeps the text, so the editor can fix it', async () => {
    render(createElement(PostToGroupMeForm, { configured: true }))
    write('Choir practice moves to 6 pm')
    const message =
      'It wasn’t posted. GroupMe had a problem of its own (HTTP 500). Try again later.'
    website.mockResolvedValue(Response.json({ message }, { status: 502 }))
    fireEvent.click(postButton())
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Post' })))

    expect(screen.getByRole('alert').textContent).toBe(message)
    expect(screen.getByRole('status').textContent).toBe('')
    expect((screen.getByLabelText('Announcement') as HTMLTextAreaElement).value).toBe(
      'Choir practice moves to 6 pm',
    )

    // Payload's own errors, such as after being signed out
    website.mockResolvedValue(
      Response.json({ errors: [{ message: 'You are not allowed.' }] }, { status: 403 }),
    )
    fireEvent.click(postButton())
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Post' })))
    expect(screen.getByRole('alert').textContent).toBe('You are not allowed.')
  })

  it('says GroupMe isn’t set up, and won’t post, until it is', () => {
    render(createElement(PostToGroupMeForm, { configured: false }))
    expect(screen.getByText(/GroupMe isn’t set up yet, so posting is switched off/)).toBeTruthy()
    write('Hello')
    expect(screen.getByRole('heading', { name: 'Goes out as 1 message' })).toBeTruthy()
    expect((postButton() as HTMLButtonElement).disabled).toBe(true)
    expect(admin.open.has(CONFIRM_MODAL)).toBe(false)
  })

  it('is told only whether there’s a bot, never its id', () => {
    vi.stubEnv('GROUPME_BOT_ID', 'test-bot-6f1e2d9c4b')
    const configured = PostToGroupMe()
    expect(configured.type).toBe(PostToGroupMeForm)
    expect(configured.props).toEqual({ configured: true })

    for (const value of [undefined, '', '  ']) {
      vi.stubEnv('GROUPME_BOT_ID', value)
      expect(PostToGroupMe().props).toEqual({ configured: false })
    }
  })
})
