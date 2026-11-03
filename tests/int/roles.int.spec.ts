// @vitest-environment node
import type { Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { User } from '@/payload-types'
import { startTestPayload } from '../helpers/testPayload'

const password = 'test-password-1'
// Payload's Forbidden, or NotFound when access is a query that excludes the document
const DENIED = /not allowed|not found/i

let payload: Payload
let stop: () => Promise<void>
let admin: User
let editor: User

// Its own database, so the first-user rule sees an empty users collection
beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('roles'))
})

afterAll(async () => {
  await stop?.()
})

const asUser = (user: User | null) => ({ user, overrideAccess: false }) as const

describe('user roles', () => {
  it('makes the first user an admin and later users editors', async () => {
    admin = await payload.create({
      collection: 'users',
      data: { email: 'admin@example.test', name: 'Ada Admin', password },
    })
    editor = await payload.create({
      collection: 'users',
      data: { email: 'editor@example.test', name: 'Ed Editor', password },
    })
    expect(admin.roles).toEqual(['admin'])
    expect(editor.roles).toEqual(['editor'])
  })

  it('only lets admins create users and change roles', async () => {
    await expect(
      payload.create({
        collection: 'users',
        data: { email: 'x@example.test', name: 'Xavier', password },
        ...asUser(editor),
      }),
    ).rejects.toThrow(DENIED)

    const self = await payload.update({
      collection: 'users',
      id: editor.id,
      data: { name: 'Ed', roles: ['admin'] },
      ...asUser(editor),
    })
    expect(self.name).toBe('Ed')
    expect(self.roles).toEqual(['editor'])

    await expect(
      payload.update({
        collection: 'users',
        id: admin.id,
        data: { name: 'Hacked' },
        ...asUser(editor),
      }),
    ).rejects.toThrow(DENIED)
    await expect(
      payload.delete({ collection: 'users', id: admin.id, ...asUser(editor) }),
    ).rejects.toThrow(DENIED)
  })

  it('keeps forms, submissions and redirects for admins, and hides form emails from the public', async () => {
    const data = {
      title: 'Contact',
      confirmationType: 'redirect' as const,
      redirect: { url: '/thanks' },
      emails: [{ emailTo: 'staff@example.test', subject: 'New message' }],
    }
    await expect(payload.create({ collection: 'forms', data, ...asUser(editor) })).rejects.toThrow(
      DENIED,
    )
    const form = await payload.create({ collection: 'forms', data, ...asUser(admin) })

    const publicForm = await payload.findByID({ collection: 'forms', id: form.id, ...asUser(null) })
    expect(publicForm.title).toBe('Contact')
    expect(publicForm.emails ?? []).toHaveLength(0)
    const editorsForm = await payload.findByID({
      collection: 'forms',
      id: form.id,
      ...asUser(editor),
    })
    expect(editorsForm.emails?.[0]?.emailTo).toBe('staff@example.test')

    await payload.create({
      collection: 'form-submissions',
      data: { form: form.id, submissionData: [{ field: 'message', value: 'Hello' }] },
      ...asUser(null),
    })
    await expect(
      payload.find({ collection: 'form-submissions', ...asUser(editor) }),
    ).rejects.toThrow(DENIED)
    expect(
      (await payload.find({ collection: 'form-submissions', ...asUser(admin) })).totalDocs,
    ).toBe(1)

    const redirect = { from: '/old', to: { type: 'custom' as const, url: 'https://example.org' } }
    await expect(
      payload.create({ collection: 'redirects', data: redirect, ...asUser(editor) }),
    ).rejects.toThrow(DENIED)
    await payload.create({
      collection: 'redirects',
      data: redirect,
      context: { disableRevalidate: true },
      ...asUser(admin),
    })
  })

  it('still lets editors manage content', async () => {
    const category = await payload.create({
      collection: 'categories',
      data: { title: 'News', slug: 'news' },
      ...asUser(editor),
    })
    expect(category.title).toBe('News')
  })

  it('never leaves the site without an admin', async () => {
    await expect(
      payload.update({
        collection: 'users',
        id: admin.id,
        data: { roles: ['editor'] },
        ...asUser(admin),
      }),
    ).rejects.toThrow('at least one admin')
    await expect(
      payload.delete({ collection: 'users', id: admin.id, ...asUser(admin) }),
    ).rejects.toThrow('at least one admin')

    // With a second admin, the first can step down
    await payload.update({
      collection: 'users',
      id: editor.id,
      data: { roles: ['admin'] },
      ...asUser(admin),
    })
    const steppedDown = await payload.update({
      collection: 'users',
      id: admin.id,
      data: { roles: ['editor'] },
      ...asUser(admin),
    })
    expect(steppedDown.roles).toEqual(['editor'])
  })

  it('keeps an admin when several are removed in one request', async () => {
    // editor is an admin now; add two more
    const more = await Promise.all(
      ['b@example.test', 'c@example.test'].map((email) =>
        payload.create({
          collection: 'users',
          data: { email, name: 'Another Admin', password, roles: ['admin'] },
        }),
      ),
    )
    const adminIds = [editor.id, ...more.map((user) => user.id)]
    const admins = { roles: { in: ['admin'] } }
    // Access checks use the user object they're given, so reload it with its new role
    const actor = await payload.findByID({ collection: 'users', id: editor.id })

    const demoted = await payload.update({
      collection: 'users',
      where: { id: { in: adminIds } },
      data: { roles: ['editor'] },
      ...asUser(actor),
    })
    expect(demoted.errors).toHaveLength(1)
    expect((await payload.count({ collection: 'users', where: admins })).totalDocs).toBe(1)

    const lastAdmin = (await payload.find({ collection: 'users', where: admins })).docs[0]
    await payload.update({
      collection: 'users',
      where: { id: { in: adminIds } },
      data: { roles: ['admin'] },
    })
    const deleted = await payload.delete({
      collection: 'users',
      where: { id: { in: adminIds } },
      ...asUser(lastAdmin),
    })
    expect(deleted.errors).toHaveLength(1)
    expect((await payload.count({ collection: 'users', where: admins })).totalDocs).toBe(1)
  })
})

describe('user names', () => {
  it('needs one, since the activity log and GroupMe announcements show it', async () => {
    const data = { email: 'nameless@example.test', password }
    await expect(payload.create({ collection: 'users', data } as never)).rejects.toThrow(/name/i)
    await expect(
      payload.create({ collection: 'users', data: { ...data, name: ' \n ' } }),
    ).rejects.toThrow(/name/i)
    await expect(
      payload.update({ collection: 'users', id: editor.id, data: { name: '   ' } }),
    ).rejects.toThrow(/name/i)
  })

  it('keeps it on one line, without spaces at either end', async () => {
    const renamed = await payload.update({
      collection: 'users',
      id: editor.id,
      data: { name: '  Ed \n  Editor ' },
    })
    expect(renamed.name).toBe('Ed Editor')
  })
})
