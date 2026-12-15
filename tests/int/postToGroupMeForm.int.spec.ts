import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PostToGroupMe } from '@/collections/GroupMePosts/PostToGroupMe'
import { CONFIRM_MODAL, PostToGroupMeForm } from '@/collections/GroupMePosts/PostToGroupMeForm'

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
    // Signed in as an editor called Ann Smith
    useAuth: () => ({ user: { id: 1, name: 'Ann Smith' } }),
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

// Two paragraphs, as an editor might write them
const PICNIC = 'Church picnic on Sunday.\n\nBring a dish to share. Everyone is welcome!'
// What every message ends with: 11 characters
const SIGNED = '\n—Ann Smith'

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

  const preview = () => screen.queryByRole('heading', { name: 'Preview' })?.nextElementSibling

  it('previews the message signed with the editor’s name, and counts it against GroupMe’s limit', () => {
    render(createElement(PostToGroupMeForm, { configured: true }))
    // Nothing to post or preview yet
    expect((postButton() as HTMLButtonElement).disabled).toBe(true)
    expect(preview()).toBeUndefined()
    expect(screen.getByText('0 of 1,000 characters')).toBeTruthy()

    // Counted and shown as it will be posted, with its ends trimmed and the name at the end
    write(`  ${PICNIC}\n\n`)
    expect(preview()?.textContent).toBe(`${PICNIC}${SIGNED}`)
    expect(screen.getByText(`${PICNIC.length + 11} of 1,000 characters`)).toBeTruthy()
    expect((postButton() as HTMLButtonElement).disabled).toBe(false)

    write('x'.repeat(989))
    expect(screen.getByText('1,000 of 1,000 characters')).toBeTruthy()
    expect((postButton() as HTMLButtonElement).disabled).toBe(false)
  })

  it('won’t post one over GroupMe’s limit, and says by how much', () => {
    render(createElement(PostToGroupMeForm, { configured: true }))
    write('x'.repeat(990))
    expect(screen.getByText('1,001 of 1,000 characters')).toBeTruthy()
    expect(
      screen.getByText(
        'GroupMe takes up to 1,000 characters a message, and this one has 1,001, counting the ' +
          '11 that sign it with your name. Shorten it, or post it in two parts.',
      ),
    ).toBeTruthy()
    // Kept whole, so the editor can see what to cut
    expect((screen.getByLabelText('Announcement') as HTMLTextAreaElement).value).toHaveLength(990)
    expect(screen.getByLabelText('Announcement').getAttribute('aria-invalid')).toBe('true')
    expect(preview()).toBeUndefined()
    expect((postButton() as HTMLButtonElement).disabled).toBe(true)
  })

  it('posts only once the editor confirms, then clears the form and shows how it went', async () => {
    render(createElement(PostToGroupMeForm, { configured: true }))
    write(PICNIC)
    fireEvent.click(postButton())
    expect(website).not.toHaveBeenCalled()
    const dialog = screen.getByRole('dialog', { name: 'Post to GroupMe?' })
    expect(dialog.textContent).toContain(
      'Everyone in the church’s GroupMe group will see this. The website can’t take it back ' +
        'once it’s posted.',
    )

    website.mockResolvedValue(Response.json({ message: 'Posted to GroupMe.' }))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Post' })))

    expect(website).toHaveBeenCalledTimes(1)
    const [url, init] = website.mock.calls[0]
    expect(url).toBe('https://example.test/api/groupme-posts/post')
    expect(init).toMatchObject({ method: 'POST', credentials: 'include' })
    // Only the text: the website knows which bot to post as, and signs it with the poster's name
    expect(JSON.parse(String(init?.body))).toEqual({ text: PICNIC })

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('status').textContent).toBe('Posted to GroupMe.')
    expect((screen.getByLabelText('Announcement') as HTMLTextAreaElement).value).toBe('')
    expect(admin.refresh).toHaveBeenCalled()
  })

  it('shows the website’s error and keeps the text, so the editor can fix it', async () => {
    render(createElement(PostToGroupMeForm, { configured: true }))
    write('Choir practice moves to 6 pm')
    const message =
      'It wasn’t posted. GroupMe is limiting how fast the bot posts (HTTP 429). Wait a few minutes.'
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
    expect(preview()?.textContent).toBe(`Hello${SIGNED}`)
    expect((postButton() as HTMLButtonElement).disabled).toBe(true)
    expect(admin.open.has(CONFIRM_MODAL)).toBe(false)
  })

  it('is told only whether there’s a bot, never its id', () => {
    vi.stubEnv('GROUPME_BOT_ID', 'test-bot-6f1e2d9c4b')
    const configured = PostToGroupMe()
    expect(configured.type).toBe(PostToGroupMeForm)
    expect(configured.props).toEqual({ configured: true, staging: false })

    for (const value of [undefined, '', '  ']) {
      vi.stubEnv('GROUPME_BOT_ID', value)
      expect(PostToGroupMe().props).toEqual({ configured: false, staging: false })
    }
  })

  it('has no bot on the staging site, whatever its settings, and says why', () => {
    vi.stubEnv('GROUPME_BOT_ID', 'test-bot-6f1e2d9c4b')
    vi.stubEnv('SITE_ENVIRONMENT', 'staging')
    expect(PostToGroupMe().props).toEqual({ configured: false, staging: true })

    render(createElement(PostToGroupMeForm, { configured: false, staging: true }))
    expect(
      screen.getByText(/This is the staging site, so posting to GroupMe is switched off/),
    ).toBeTruthy()
    expect(screen.queryByText(/isn’t set up yet/)).toBeNull()
    write('Hello')
    expect((postButton() as HTMLButtonElement).disabled).toBe(true)
  })
})
