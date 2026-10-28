// @vitest-environment node
import { rmSync } from 'fs'
import os from 'os'
import path from 'path'
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { promoteUsersWithoutRoles } from '@/collections/Users/hooks/roles'
import type { User } from '@/payload-types'

// Its own database, so the first-user rule sees an empty users collection
const dbFile = path.join(os.tmpdir(), `cbc-roles-${process.pid}.db`)
const password = 'test-password-1'
// Payload's Forbidden, or NotFound when access is a query that excludes the document
const DENIED = /not allowed|not found/i

let payload: Payload
let admin: User
let editor: User

beforeAll(async () => {
  rmSync(dbFile, { force: true })
  process.env.DATABASE_URL = `file:${dbFile}`
  const { default: config } = await import('@/payload.config')
  payload = await getPayload({ config: await config })
})

afterAll(async () => {
  await payload?.destroy()
  try {
    rmSync(dbFile, { force: true })
  } catch {
    // Windows can keep the file locked a little longer; it's in the temp folder anyway
  }
})

const asUser = (user: User | null) => ({ user, overrideAccess: false }) as const

describe('user roles', () => {
  it('makes the first user an admin and later users editors', async () => {
    admin = await payload.create({
      collection: 'users',
      data: { email: 'admin@example.test', password },
    })
    editor = await payload.create({
      collection: 'users',
      data: { email: 'editor@example.test', password },
    })
    expect(admin.roles).toEqual(['admin'])
    expect(editor.roles).toEqual(['editor'])
  })

  it('only lets admins create users and change roles', async () => {
    await expect(
      payload.create({
        collection: 'users',
        data: { email: 'x@example.test', password },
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
})

describe('promoteUsersWithoutRoles', () => {
  const fakePayload = (docs: Partial<User>[]) =>
    ({
      find: vi.fn().mockResolvedValue({ docs }),
      update: vi.fn().mockResolvedValue({}),
      logger: { info: vi.fn(), error: vi.fn() },
    }) as unknown as Payload & { update: ReturnType<typeof vi.fn> }

  it('makes users without roles admins while there is no admin', async () => {
    const fake = fakePayload([
      { id: 1, email: 'owner@example.test' },
      { id: 2, email: 'editor@example.test', roles: ['editor'] },
    ])
    await promoteUsersWithoutRoles(fake)
    expect(fake.update).toHaveBeenCalledTimes(1)
    expect(fake.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: 1, data: { roles: ['admin'] } }),
    )
  })

  it('does nothing once anyone is an admin', async () => {
    const fake = fakePayload([
      { id: 1, email: 'owner@example.test' },
      { id: 2, roles: ['admin'] },
    ])
    await promoteUsersWithoutRoles(fake)
    expect(fake.update).not.toHaveBeenCalled()
  })
})
