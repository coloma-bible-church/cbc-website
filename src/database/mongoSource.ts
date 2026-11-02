import type { Db, Document } from 'mongodb'

import { isThrottled } from '../sermons/importMapping'
import type { Source } from './copy'

const MAX_ATTEMPTS = 10
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Whether a read is worth trying again: Cosmos DB was too busy (16500), or the network blinked */
const retryable = (err: unknown) =>
  isThrottled(err) ||
  (err instanceof Error &&
    /^MongoNetwork(Timeout)?Error$|^MongoServerSelectionError$/.test(err.name))

/** Runs a read, trying again while Cosmos DB is busy, for up to two and a half minutes */
async function retrying<T>(read: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await read()
    } catch (err) {
      if (!retryable(err) || attempt >= MAX_ATTEMPTS) throw err
      await sleep(Math.min(30_000, 500 * 2 ** attempt))
    }
  }
}

/**
 * The site's MongoDB (Cosmos DB for MongoDB) as the copy's source. It only reads, a page at a
 * time, without transactions (Cosmos DB has none across collections), so a read-only key does.
 */
export function mongoSource(db: Db, { pageSize = 1000 } = {}): Source {
  return {
    async collections() {
      const list = await retrying(() => db.listCollections({}, { nameOnly: true }).toArray())
      return list.map((c) => c.name)
    },
    async ids(name) {
      const ids: unknown[] = []
      // A page at a time by _id, so a busy Cosmos DB only means retrying the one page
      for (let last: unknown; ;) {
        const filter: Document = last === undefined ? {} : { _id: { $gt: last } }
        const page = await retrying(() =>
          db
            .collection(name)
            .find(filter, { projection: { _id: 1 } })
            .sort({ _id: 1 })
            .limit(pageSize)
            .toArray(),
        )
        ids.push(...page.map((doc) => doc._id))
        if (page.length < pageSize) return ids
        last = page[page.length - 1]._id
      }
    },
    async read(name, ids) {
      return retrying(() =>
        db
          .collection(name)
          .find({ _id: { $in: ids as never[] } })
          .toArray(),
      )
    },
    async count(name) {
      return retrying(() => db.collection(name).countDocuments({}))
    },
  }
}
