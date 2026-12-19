// @vitest-environment node
import type { Payload } from 'payload'
import { afterAll, beforeAll, expect, it } from 'vitest'

import { promoteUsersWithoutRoles } from '@/collections/Users/hooks/roles'
import { startTestPayload } from '../helpers/testPayload'

let payload: Payload
let stop: () => Promise<void>

beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('promote'))
})

afterAll(async () => {
  await stop?.()
})

const password = 'test-password-1'
const rolesOf = async (id: number) =>
  (await payload.findByID({ collection: 'users', id, depth: 0 })).roles ?? []

// Stores an account the way it was saved before roles existed, bypassing hooks
const clearRoles = (id: number) =>
  payload.db.updateOne({ collection: 'users', id, data: { roles: [] } })

it('makes accounts saved before roles existed admins, only while there is no admin', async () => {
  const owner = await payload.create({
    collection: 'users',
    data: { email: 'owner@example.test', name: 'Owen Owner', password },
  })
  const editor = await payload.create({
    collection: 'users',
    data: { email: 'ed@example.test', name: 'Ed Editor', password, roles: ['pages'] },
  })
  await clearRoles(owner.id)

  // Nothing pretends the owner is an editor
  expect(await rolesOf(owner.id)).toEqual([])

  await promoteUsersWithoutRoles(payload)
  expect(await rolesOf(owner.id)).toEqual(['admin'])
  expect(await rolesOf(editor.id)).toEqual(['pages'])

  // With an admin in place, an account without roles stays as it is
  await clearRoles(editor.id)
  await promoteUsersWithoutRoles(payload)
  expect(await rolesOf(editor.id)).toEqual([])
})
