declare global {
  namespace NodeJS {
    interface ProcessEnv {
      PAYLOAD_SECRET: string
      DATABASE_URL: string
      // A local PostgreSQL server for the tests (tests/helpers/testPayload.ts); unset, SQLite
      TEST_DATABASE_URL?: string
      // The site's own address, read through src/utilities/getURL.ts; unset, http://localhost:3000
      NEXT_PUBLIC_SERVER_URL?: string
      // production, staging, or unset for local development and the tests
      // (src/utilities/siteEnvironment.ts)
      SITE_ENVIRONMENT?: string
      // The church's GroupMe bot; unset until it's made (docs/OPERATIONS.md, GroupMe announcements)
      GROUPME_BOT_ID?: string
      // Signing in to Google for the bulletin and the calendar (docs/OPERATIONS.md, Google); unset
      // in local development and the restore drill, which leaves Google switched off
      GOOGLE_AUDIENCE?: string
      GOOGLE_WORKLOAD_PROVIDER?: string
      GOOGLE_SERVICE_ACCOUNT?: string
      GOOGLE_BULLETIN_DOC?: string
      GOOGLE_CALENDAR_ID?: string
      // Where pages load Media's pictures from: the media storage account's container,
      // https://st<unique>.blob.core.windows.net/media (src/media/publicUrl.ts). Unset, as in
      // local development and the tests, the site's own addresses.
      MEDIA_PUBLIC_URL?: string
      // Set by App Service for the web app's managed identity (src/utilities/managedIdentity.ts)
      IDENTITY_ENDPOINT?: string
      IDENTITY_HEADER?: string
    }
  }
}

// If this file has no import/export statements (i.e. is a script)
// convert it into a module by adding an empty export statement.
export {}
