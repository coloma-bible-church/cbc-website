// @vitest-environment node
import type { Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { startTestPayload } from '../helpers/testPayload'

const WEEK = 7 * 24 * 60 * 60

let payload: Payload
let stop: () => Promise<void>

beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('signInLength'))
})

afterAll(async () => {
  await stop?.()
})

describe('how long a sign-in lasts', () => {
  it('is a week, not Payload’s 2 hours', async () => {
    expect(payload.collections.users.config.auth.tokenExpiration).toBe(WEEK)

    await payload.create({
      collection: 'users',
      data: { email: 'bot@example.test', name: 'The Bot', password: 'test-password-1' },
    })
    const { token } = await payload.login({
      collection: 'users',
      data: { email: 'bot@example.test', password: 'test-password-1' },
    })
    const { exp, iat } = JSON.parse(Buffer.from(token!.split('.')[1], 'base64url').toString())
    expect(exp - iat).toBe(WEEK)
  })
})
