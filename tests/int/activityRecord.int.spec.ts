// @vitest-environment node
import type { PayloadRequest } from 'payload'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { type Entry, personOf, recordActivity, UNJOINED_WAIT_MS } from '@/activity/record'

const entry: Entry = {
  action: 'updated',
  audience: 'editors',
  who: 'Ed Editor (editor@example.test)',
  itemType: 'sermons',
  kind: 'Sermon',
  docId: 1,
  title: 'Grace Abounds',
  changedFields: ['description'],
}

/** A request as recordActivity sees it, whose database answers a write after `ms` */
function request({
  ms,
  fails = false,
  transactionID,
}: {
  ms: number
  fails?: boolean
  transactionID?: number
}) {
  const create = vi.fn(
    () =>
      new Promise((resolve, reject) =>
        setTimeout(() => (fails ? reject(new Error('Request rate is large')) : resolve(null)), ms),
      ),
  )
  const warn = vi.fn()
  const req = { payload: { db: { create }, logger: { warn } }, context: {}, transactionID }
  return { req: req as unknown as PayloadRequest, create, warn }
}

/** Starts recording, and says whether it has finished */
function start(req: PayloadRequest) {
  let finished = false
  const done = recordActivity(req, entry).then(() => {
    finished = true
  })
  return { done, finished: () => finished }
}

describe('writing an activity entry', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('waits only a moment for a write outside a transaction, as when a database throttles it', async () => {
    // A database may retry a throttled write for up to a minute
    const { req, create, warn } = request({ ms: 60_000, fails: true })
    const recording = start(req)
    await vi.advanceTimersByTimeAsync(UNJOINED_WAIT_MS - 1)
    expect(recording.finished()).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(recording.finished()).toBe(true)
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'activity', returning: false, req }),
    )
    expect(warn).not.toHaveBeenCalled()

    // A write that fails later is still logged
    await vi.advanceTimersByTimeAsync(60_000)
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ msg: expect.stringContaining("Couldn't add to the activity log") }),
    )
  })

  it('finishes as soon as a quick write outside a transaction is done', async () => {
    const { req } = request({ ms: 20 })
    const recording = start(req)
    await vi.advanceTimersByTimeAsync(20)
    expect(recording.finished()).toBe(true)
    // Nothing left waiting
    expect(vi.getTimerCount()).toBe(0)
  })

  it('waits for the whole write in a transaction, so the entry is in it', async () => {
    const { req, warn } = request({ ms: 5_000, transactionID: 1 })
    const recording = start(req)
    await vi.advanceTimersByTimeAsync(UNJOINED_WAIT_MS * 2)
    expect(recording.finished()).toBe(false)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(recording.finished()).toBe(true)
    expect(warn).not.toHaveBeenCalled()
  })

  it('never throws, even when the write does at once', async () => {
    const warn = vi.fn()
    const create = vi.fn(() => {
      throw new Error('No connection')
    })
    const req = { payload: { db: { create }, logger: { warn } }, context: {} }
    await expect(recordActivity(req as unknown as PayloadRequest, entry)).resolves.toBeUndefined()
    expect(warn).toHaveBeenCalledOnce()
  })
})

describe('naming who did something', () => {
  it('always keeps the email, however a name is padded', () => {
    // Zero-width spaces don't count as spaces, so they could otherwise push the email off the end
    const padded = personOf({ name: `Ada Admin${'​'.repeat(300)}`, email: 'ed@example.test' })
    expect(padded).toBe('Ada Admin (ed@example.test)')
    const long = personOf({ name: 'A'.repeat(500), email: 'ed@example.test' })
    expect(long.endsWith('(ed@example.test)')).toBe(true)
    expect(long.length).toBeLessThanOrEqual(200)
  })
})
