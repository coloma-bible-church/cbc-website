// @vitest-environment node
import { createLocalReq, registerFirstUserOperation, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { startTestPayload } from '../helpers/testPayload'

const password = 'test-password-1'

let payload: Payload
let stop: () => Promise<void>

// Its own database, so the first-user rule sees an empty users collection
beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('firstUser'))
})

afterAll(async () => {
  await stop?.()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

// What /api/users/first-register (behind /admin/create-first-user) runs for an anonymous visitor
const registerFirstUser = async (email: string) =>
  registerFirstUserOperation({
    collection: payload.collections.users,
    data: { email, name: 'Owen Owner', password },
    req: await createLocalReq({ req: { payloadAPI: 'REST' } }, payload),
  })

const removeAllUsers = () => payload.db.deleteMany({ collection: 'users', where: {} })

describe('first user', () => {
  it('can’t be created through the API in production', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    await expect(registerFirstUser('intruder@example.test')).rejects.toThrow(
      'Creating the first account is switched off',
    )
    await expect(
      payload.create({
        collection: 'users',
        data: { email: 'intruder@example.test', name: 'Ivy Intruder', password },
        overrideAccess: true,
        req: { payloadAPI: 'REST' },
      }),
    ).rejects.toThrow('switched off')
    expect((await payload.count({ collection: 'users' })).totalDocs).toBe(0)
  })

  it('can be created in production while ALLOW_FIRST_USER is true, and becomes an admin', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('ALLOW_FIRST_USER', 'true')
    const { user } = await registerFirstUser('owner@example.test')
    expect(user?.roles).toEqual(['admin'])
    await removeAllUsers()
  })

  it('can still be created in local development', async () => {
    const { user } = await registerFirstUser('developer@example.test')
    expect(user?.roles).toEqual(['admin'])
  })

  it('leaves scripts and signed-in admins able to add users in production', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const admin = (await payload.find({ collection: 'users' })).docs[0]

    // With only the roles given: none, here
    const fromScript = await payload.create({
      collection: 'users',
      data: { email: 'script@example.test', name: 'Sam Script', password },
    })
    expect(fromScript.roles ?? []).toEqual([])

    const fromAdmin = await payload.create({
      collection: 'users',
      data: { email: 'added@example.test', name: 'Addie Added', password, roles: ['sermons'] },
      overrideAccess: false,
      user: admin,
      req: { payloadAPI: 'REST' },
    })
    expect(fromAdmin.roles).toEqual(['sermons'])
  })
})

describe('forgot password', () => {
  it('sends one reset email per account a minute', async () => {
    const email = 'script@example.test'
    expect(payload.collections.users.config.auth.forgotPassword?.minRequestInterval).toBe(60_000)
    const first = await payload.forgotPassword({ collection: 'users', data: { email } })
    expect(first).toEqual(expect.any(String))
    // Answered the same as an unknown email, with nothing sent
    expect(await payload.forgotPassword({ collection: 'users', data: { email } })).toBeNull()
    expect(
      await payload.forgotPassword({ collection: 'users', data: { email: 'nobody@example.test' } }),
    ).toBeNull()

    // The first email's link still works
    const user = await payload.resetPassword({
      collection: 'users',
      data: { token: first as string, password: 'a-new-password-1' },
      overrideAccess: true,
    })
    expect(user.user?.email).toBe(email)
  })
})
