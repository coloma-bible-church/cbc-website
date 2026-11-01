import type { Payload } from 'payload'

import { describe, it, beforeAll, afterAll, expect } from 'vitest'

import { startTestPayload } from '../helpers/testPayload'

let payload: Payload
let stop: () => Promise<void>

describe('API', () => {
  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('api'))
  })

  afterAll(async () => {
    await stop?.()
  })

  it('fetches users', async () => {
    const users = await payload.find({
      collection: 'users',
    })
    expect(users).toBeDefined()
  })
})
