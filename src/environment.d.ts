declare global {
  namespace NodeJS {
    interface ProcessEnv {
      PAYLOAD_SECRET: string
      DATABASE_URL: string
      // A local PostgreSQL server for the tests (tests/helpers/testPayload.ts); unset, SQLite
      TEST_DATABASE_URL?: string
      // The MongoDB the move to PostgreSQL copies from (scripts/copy-mongo-to-postgres.ts), and the
      // test of it (tests/int/copyMongoToPostgres.int.spec.ts): unset, that test is skipped
      MONGO_URL?: string
      NEXT_PUBLIC_SERVER_URL: string
      VERCEL_PROJECT_PRODUCTION_URL: string
      // The church's GroupMe bot; unset until it's made (docs/OPERATIONS.md, GroupMe announcements)
      GROUPME_BOT_ID?: string
    }
  }
}

// If this file has no import/export statements (i.e. is a script)
// convert it into a module by adding an empty export statement.
export {}
