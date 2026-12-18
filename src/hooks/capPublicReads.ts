import type { CollectionBeforeOperationHook, CollectionSlug } from 'payload'

import { hasRole } from '@/access/roles'

// A whole number above 0, and small enough that a page of 50 still makes an offset the database
// takes (?page=1e20 would be an offset of 1e21, which PostgreSQL turns down)
const whole = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) > 0

/**
 * Anonymous REST and GraphQL requests, and those of accounts with no role, could otherwise read a
 * whole collection at once
 * (?limit=0&depth=2), which uses up the database's shared throughput for the whole site.
 * The site's own pages use the Local API and aren't limited. Neither are the lookups Payload makes
 * to fill in a capped read's relationships (they pass currentDepth, 0 included): they only fetch
 * documents the capped read points to, and capping them would leave some as bare ids.
 *
 * A limit, page or depth that isn't a whole number above 0 gets the default (10, the first page,
 * 0). Payload reads a negative limit as no limit at all, and the database does the same with one
 * that isn't a number (?limit=all, which Payload passes on as text). The database turns down a
 * fractional limit (and PostgreSQL a negative page), a server error that a handful of junk
 * addresses could repeat often enough to set off the server-error alert.
 */
export function capPublicReads<T extends CollectionSlug>(): CollectionBeforeOperationHook<T> {
  return ({ args, operation, req }) => {
    if (operation !== 'read' || hasRole(req.user) || req.payloadAPI === 'local') return args
    if ((args as { currentDepth?: number }).currentDepth !== undefined) return args
    const { limit, page, depth } = args as { limit?: unknown; page?: unknown; depth?: unknown }
    return {
      ...args,
      pagination: true,
      limit: whole(limit) ? Math.min(limit, 50) : 10,
      page: whole(page) ? page : 1,
      depth: whole(depth) ? Math.min(depth, 1) : 0,
    }
  }
}
