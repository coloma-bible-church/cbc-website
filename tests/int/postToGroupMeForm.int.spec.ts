import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Children, createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { GroupMePosts } from '@/collections/GroupMePosts'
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
  type Props = {
    children?: ReactNode
    className?: string
    disabled?: boolean
    extraButtonProps?: Record<string, unknown>
    onClick?: () => void
  }
  return {
    useModal,
    // Signed in as an editor called Ann Smith
    useAuth: () => ({ user: { id: 1, name: 'Ann Smith' } }),
    useConfig: () => ({ config: { routes: { api: '/api' }, serverURL: 'https://example.test' } }),
    Banner: ({ children }: Props) => createElement('div', null, children),
    // As Payload's: extraButtonProps last, and no click while disabled
    Button: ({ children, className, disabled, extraButtonProps, onClick }: Props) =>
      createElement(
        'button',
        {
          className,
          disabled,
          onClick: disabled ? undefined : onClick,
          type: 'button',
          ...extraButtonProps,
        },
        children,
      ),
    ViewDescription: ({ description }: { description?: string }) =>
      createElement('div', { className: 'custom-view-description' }, description),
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

// The props of the form among what's rendered, if it's there
const formIn = (element: ReactElement) => {
  const children = Children.toArray((element.props as { children?: ReactNode }).children)
  const form = children.find(
    (child): child is ReactElement => isValidElement(child) && child.type === PostToGroupMeForm,
  )
  return form?.props
}

const DESCRIPTION = GroupMePosts.admin?.description as string

// What Payload hands the description on each page (renderListViewSlots and renderDocumentSlots in
// @payloadcms/next), leaving out what every page gets: the list's comes with the posts it shows,
// and a post's own page has an id once the post is saved
const ON_LIST = {
  collectionSlug: 'groupme-posts',
  description: DESCRIPTION,
  data: { docs: [], totalDocs: 0, page: 1 },
  limit: 10,
}
const ON_NEW_POST = { collectionSlug: 'groupme-posts', description: DESCRIPTION, id: undefined }
const ON_POST = { collectionSlug: 'groupme-posts', description: DESCRIPTION, id: 3 }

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
  // Whether Post won't post: it says so, and keeps its place in the tab order, never disabled
  const blocked = () => {
    expect((postButton() as HTMLButtonElement).disabled).toBe(false)
    const said = postButton().getAttribute('aria-disabled') === 'true'
    expect(postButton().classList.contains('btn--disabled')).toBe(said)
    return said
  }
  // What the elements an element's aria-describedby names say, in order
  const described = (element: HTMLElement) =>
    (element.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent ?? `(no #${id})`)
  // What the alert or status regions say, leaving out empty ones
  const announced = (role: 'alert' | 'status') =>
    screen
      .getAllByRole(role)
      .map((region) => region.textContent)
      .filter(Boolean)

  const preview = () => screen.queryByRole('heading', { name: 'Preview' })?.nextElementSibling

  it('previews the message signed with the editor’s name, and counts it against GroupMe’s limit', () => {
    render(createElement(PostToGroupMeForm, { configured: true }))
    // Nothing to post or preview yet
    expect(blocked()).toBe(true)
    expect(preview()).toBeUndefined()
    expect(screen.getByText('0 of 1,000 characters')).toBeTruthy()
    // The count is read with the box, after its label
    expect(described(screen.getByLabelText('Announcement'))).toEqual(['0 of 1,000 characters', ''])

    // Counted and shown as it will be posted, with its ends trimmed and the name at the end
    write(`  ${PICNIC}\n\n`)
    expect(preview()?.textContent).toBe(`${PICNIC}${SIGNED}`)
    expect(screen.getByText(`${PICNIC.length + 11} of 1,000 characters`)).toBeTruthy()
    expect(blocked()).toBe(false)

    write('x'.repeat(989))
    expect(screen.getByText('1,000 of 1,000 characters')).toBeTruthy()
    expect(blocked()).toBe(false)
    expect(screen.getByLabelText('Announcement').getAttribute('aria-invalid')).toBe('false')
    expect(announced('alert')).toEqual([])
  })

  it('won’t post one over GroupMe’s limit, and says by how much', () => {
    render(createElement(PostToGroupMeForm, { configured: true }))
    write('x'.repeat(990))
    const tooLong =
      'GroupMe takes up to 1,000 characters a message, and this one has 1,001, counting the ' +
      '11 that sign it with your name. Shorten it, or post it in two parts.'
    expect(screen.getByText('1,001 of 1,000 characters')).toBeTruthy()
    // Announced as it appears, in a region that was already on the page
    expect(announced('alert')).toEqual([tooLong])
    // Kept whole, so the editor can see what to cut
    const box = screen.getByLabelText('Announcement') as HTMLTextAreaElement
    expect(box.value).toHaveLength(990)
    // And the box is read as invalid, with the count and why
    expect(box.getAttribute('aria-invalid')).toBe('true')
    expect(described(box)).toEqual(['1,001 of 1,000 characters', tooLong])
    expect(preview()).toBeUndefined()

    // Post can still be reached, to hear why it won't post, and does nothing when chosen
    expect(blocked()).toBe(true)
    expect(described(postButton())).toEqual([tooLong])
    fireEvent.click(postButton())
    expect(admin.open.has(CONFIRM_MODAL)).toBe(false)

    // Short enough again: the message goes, and Post posts
    write('x'.repeat(989))
    expect(announced('alert')).toEqual([])
    expect(box.getAttribute('aria-invalid')).toBe('false')
    expect(blocked()).toBe(false)
    fireEvent.click(postButton())
    expect(admin.open.has(CONFIRM_MODAL)).toBe(true)
  })

  it('says to write the announcement first when Post is chosen with nothing written', () => {
    render(createElement(PostToGroupMeForm, { configured: true }))
    expect(announced('alert')).toEqual([])
    fireEvent.click(postButton())
    expect(admin.open.has(CONFIRM_MODAL)).toBe(false)
    expect(announced('alert')).toEqual(['Write the announcement first.'])
    const box = screen.getByLabelText('Announcement')
    expect(box.getAttribute('aria-invalid')).toBe('true')
    expect(described(postButton())).toEqual(['Write the announcement first.'])

    // Spaces alone aren't an announcement
    write('   ')
    expect(announced('alert')).toEqual(['Write the announcement first.'])
    write('Hello')
    expect(announced('alert')).toEqual([])
    expect(box.getAttribute('aria-invalid')).toBe('false')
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
    // Emptied by posting, which isn't a mistake to point out
    expect(announced('alert')).toEqual([])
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

    expect(announced('alert')).toEqual([message])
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
    expect(announced('alert')).toEqual(['You are not allowed.'])
  })

  it('says GroupMe isn’t set up, and won’t post, until it is', () => {
    render(createElement(PostToGroupMeForm, { configured: false }))
    const off =
      'GroupMe isn’t set up yet, so posting is switched off. An admin can set it up as ' +
      '“GroupMe announcements” in docs/OPERATIONS.md describes.'
    expect(screen.getByText(off)).toBeTruthy()
    // Post says why it won't post, and choosing it doesn't ask to write something first
    expect(blocked()).toBe(true)
    expect(described(postButton())).toEqual([off, ''])
    fireEvent.click(postButton())
    expect(announced('alert')).toEqual([])
    write('Hello')
    expect(preview()?.textContent).toBe(`Hello${SIGNED}`)
    expect(blocked()).toBe(true)
    fireEvent.click(postButton())
    expect(admin.open.has(CONFIRM_MODAL)).toBe(false)
  })

  it('is told only whether there’s a bot, never its id', () => {
    vi.stubEnv('GROUPME_BOT_ID', 'test-bot-6f1e2d9c4b')
    expect(formIn(PostToGroupMe(ON_LIST))).toEqual({
      configured: true,
      staging: false,
    })

    for (const value of [undefined, '', '  ']) {
      vi.stubEnv('GROUPME_BOT_ID', value)
      expect(formIn(PostToGroupMe(ON_LIST))).toEqual({
        configured: false,
        staging: false,
      })
    }
  })

  it('has no bot on the staging site, whatever its settings, and says why', () => {
    vi.stubEnv('GROUPME_BOT_ID', 'test-bot-6f1e2d9c4b')
    vi.stubEnv('SITE_ENVIRONMENT', 'staging')
    expect(formIn(PostToGroupMe(ON_LIST))).toEqual({
      configured: false,
      staging: true,
    })

    render(createElement(PostToGroupMeForm, { configured: false, staging: true }))
    expect(
      screen.getByText(/This is the staging site, so posting to GroupMe is switched off/),
    ).toBeTruthy()
    expect(screen.queryByText(/isn’t set up yet/)).toBeNull()
    write('Hello')
    expect(blocked()).toBe(true)
  })
})

describe('the GroupMe posts’ description', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllEnvs()
  })

  it('is followed by the form in the list, after the page’s heading and before the search', () => {
    expect(GroupMePosts.admin?.components).toEqual({
      Description: '@/collections/GroupMePosts/PostToGroupMe#PostToGroupMe',
    })
    render(PostToGroupMe(ON_LIST))
    const description = screen.getByText(DESCRIPTION)
    const heading = screen.getByRole('heading', { level: 2, name: 'Post to GroupMe' })
    expect(description.compareDocumentPosition(heading)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })

  it('is alone on a post’s own page, a new one’s included', () => {
    vi.stubEnv('GROUPME_BOT_ID', 'test-bot-6f1e2d9c4b')
    for (const page of [ON_POST, ON_NEW_POST]) {
      render(PostToGroupMe(page))
      expect(screen.getByText(DESCRIPTION)).toBeTruthy()
      expect(screen.queryByRole('heading')).toBeNull()
      expect(screen.queryByLabelText('Announcement')).toBeNull()
      cleanup()
    }
  })
})
