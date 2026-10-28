import type { CollectionBeforeOperationHook, CollectionSlug } from 'payload'

/**
 * Anonymous REST and GraphQL requests could otherwise read a whole collection at once
 * (?limit=0&depth=2), which uses up the database's shared throughput for the whole site.
 * The site's own pages use the Local API and aren't limited. Neither are the lookups Payload makes
 * to fill in a capped read's relationships (they pass currentDepth, 0 included): they only fetch
 * documents the capped read points to, and capping them would leave some as bare ids.
 */
export function capPublicReads<T extends CollectionSlug>(): CollectionBeforeOperationHook<T> {
  return ({ args, operation, req }) => {
    if (operation !== 'read' || req.user || req.payloadAPI === 'local') return args
    if ((args as { currentDepth?: number }).currentDepth !== undefined) return args
    const { limit, depth } = args as { limit?: number; depth?: number }
    return {
      ...args,
      pagination: true,
      limit: Math.min(limit || 10, 50),
      depth: Math.min(depth ?? 0, 1),
    }
  }
}
