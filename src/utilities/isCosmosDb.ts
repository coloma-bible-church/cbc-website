/**
 * Whether the site's database is Cosmos DB for MongoDB (RU), which needs settings of its own and
 * can't do all that MongoDB does. Here rather than in src/payload.config.ts, so collections can ask
 * too: a collection importing the config would be circular.
 */
export const isCosmosDb = (url = process.env.DATABASE_URL) =>
  Boolean(url?.includes('.mongo.cosmos.azure.com'))
