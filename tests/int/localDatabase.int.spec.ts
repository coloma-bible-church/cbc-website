// @vitest-environment node
import type { Payload } from 'payload'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { isLocalDatabase } from '@/utilities/localDatabase'
import { cleanupTestUser, seedTestUser, testUser } from '../helpers/seedUser'
import { startTestPayload } from '../helpers/testPayload'

// Next.js isn't running here
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

const SITE_DATABASE =
  'postgres://cbcadmin:secret@site-db.postgres.invalid:5432/cbc?sslmode=verify-full'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('a database on this computer', () => {
  it('is a SQLite file', () => {
    expect(isLocalDatabase('file:./db.db')).toBe(true)
    expect(isLocalDatabase('file:C:/Users/someone/AppData/Local/Temp/cbc.db')).toBe(true)
  })

  it('is PostgreSQL at localhost, 127.0.0.1 or [::1]', () => {
    expect(isLocalDatabase('postgres://postgres:dev@127.0.0.1:5432/cbc')).toBe(true)
    expect(isLocalDatabase('postgresql://postgres:dev@localhost/cbc')).toBe(true)
    expect(isLocalDatabase('postgres://postgres:dev@LocalHost:5432/cbc')).toBe(true)
    expect(isLocalDatabase('postgres://postgres:dev@[::1]:5432/cbc')).toBe(true)
    expect(isLocalDatabase('postgres://postgres:dev@localhost/cbc?host=127.0.0.1')).toBe(true)
  })

  it('isn’t the site’s database or any other server', () => {
    expect(isLocalDatabase(SITE_DATABASE)).toBe(false)
    expect(isLocalDatabase('postgres://postgres:dev@192.168.1.20:5432/cbc')).toBe(false)
    expect(isLocalDatabase('postgres://postgres:dev@localhost.example.com/cbc')).toBe(false)
    expect(isLocalDatabase('postgres://postgres:dev@127.0.0.2/cbc')).toBe(false)
  })

  it('isn’t a local-looking URL whose query string names another host, which the driver uses', () => {
    expect(
      isLocalDatabase('postgres://postgres:dev@localhost/cbc?host=site-db.postgres.invalid'),
    ).toBe(false)
    expect(
      isLocalDatabase('postgres://postgres:dev@localhost/cbc?host=localhost&host=db.example'),
    ).toBe(false)
  })

  it('isn’t a URL with no host, which the driver fills in from PGHOST', () => {
    expect(isLocalDatabase('postgres:///cbc')).toBe(false)
    expect(isLocalDatabase('postgres://postgres:dev@/cbc')).toBe(false)
  })

  it('isn’t a missing, empty or unreadable URL', () => {
    expect(isLocalDatabase(undefined)).toBe(false)
    expect(isLocalDatabase('')).toBe(false)
    expect(isLocalDatabase('mysql://root@localhost/cbc')).toBe(false)
    expect(isLocalDatabase('postgres://[not a host/cbc')).toBe(false)
  })

  it('is the only kind the tests make and drop databases on', async () => {
    vi.stubEnv(
      'TEST_DATABASE_URL',
      'postgres://postgres:dev@localhost:5432/postgres?host=site-db.postgres.invalid',
    )
    await expect(startTestPayload('refused')).rejects.toThrow('on this computer')
  })
})

describe('the e2e tests’ admin account', () => {
  let payload: Payload
  let stop: () => Promise<void>

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('localDatabase'))
  })

  afterAll(async () => {
    await stop?.()
  })

  const accounts = async () =>
    (await payload.find({ collection: 'users', where: { email: { equals: testUser.email } } })).docs

  it('isn’t made, or removed, on a database that isn’t on this computer', async () => {
    vi.stubEnv('DATABASE_URL', SITE_DATABASE)
    await expect(seedTestUser()).rejects.toThrow('only on a database on this computer')
    await expect(cleanupTestUser()).rejects.toThrow('only on a database on this computer')
    expect(await accounts()).toEqual([])
  })

  it('isn’t the Payload template’s known account, and has a password of its own', () => {
    expect(testUser.email).toMatch(/@example\.test$/)
    expect(testUser.password).not.toBe('test')
    expect(testUser.password.length).toBeGreaterThanOrEqual(32)
  })

  it('is an admin who can sign in with this run’s password, in place of one a stopped run left', async () => {
    await payload.create({
      collection: 'users',
      data: {
        email: testUser.email,
        name: 'Left Behind',
        password: 'an-earlier-run',
        roles: ['admin'],
      },
    })
    await seedTestUser()
    const found = await accounts()
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ name: testUser.name, roles: ['admin'] })
    const { user } = await payload.login({
      collection: 'users',
      data: { email: testUser.email, password: testUser.password },
    })
    expect(user?.email).toBe(testUser.email)
  })

  it('is removed afterwards', async () => {
    await cleanupTestUser()
    expect(await accounts()).toEqual([])
  })
})
