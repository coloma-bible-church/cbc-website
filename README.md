# Coloma Bible Church website

This is the source code for Coloma Bible Church's upcoming website.

Design work is in progress at https://www.figma.com/design/2IT4Lc1iTPImJCnFQwWJWo/

The current build is deployed at **<https://app-heedy36tgrl2q.azurewebsites.net>**, hidden from search engines until it moves to colomabible.org.

It's built with [Payload CMS](https://payloadcms.com) 3 and [Next.js](https://nextjs.org) 16, starting from the official [Payload Website Template](https://github.com/payloadcms/payload/blob/3.x/templates/website). See the template's documentation for how pages, posts, the layout builder, drafts, live preview, search, redirects and scheduled publishing work.

## Local development

Requirements: Node.js 22 or newer (CI uses 24) and pnpm 12.

1. Copy the example environment file: `cp .env.example .env`
2. In `.env`, set `DATABASE_URL`. The simplest option is a local SQLite file: `DATABASE_URL=file:./db.db`. A `mongodb://` connection string also works, and uses the same database adapter as production. To run MongoDB locally, use the version the nightly backups are restored into: `docker run -d -p 27017:27017 mongo:7.0`, then `DATABASE_URL=mongodb://127.0.0.1/cbc`. A `postgres://` connection string uses PostgreSQL: `docker run -d -p 5432:5432 -e POSTGRES_PASSWORD=dev postgres:17`, then `DATABASE_URL=postgres://postgres:dev@127.0.0.1:5432/cbc`. Payload creates that database and its tables itself, since it is on your computer; see [Changing the database's tables](docs/OPERATIONS.md#changing-the-databases-tables) before changing a collection.
3. Install and run: `pnpm install && pnpm dev`
4. Open <http://localhost:3000/admin> to create your first user, who becomes an admin. The dashboard's **Seed** button can fill the database with demo content; it's disabled in production.

Useful scripts:

| Command                   | What it does                                                                                    |
| ------------------------- | ----------------------------------------------------------------------------------------------- |
| `pnpm dev`                | Start the development server                                                                    |
| `pnpm lint`               | Run ESLint                                                                                      |
| `pnpm build:ci`           | Production build without a database (what CI runs)                                              |
| `pnpm test:int`           | Run the tests, each file on a throwaway SQLite database, or PostgreSQL with `TEST_DATABASE_URL` |
| `pnpm generate:types`     | Regenerate `src/payload-types.ts` after changing a schema                                       |
| `pnpm generate:importmap` | Regenerate the admin import map after adding components                                         |

## Deployment

Every push to `main` deploys to Azure through [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml):

1. **checks**: Bicep lint, ESLint, Prettier, a type-check and the tests (`pnpm test:int`, against a throwaway SQLite database). Alongside it, **Tests on PostgreSQL** runs the same tests on a throwaway PostgreSQL 17, plus the copy from MongoDB that the **Move database** workflow makes (from a throwaway MongoDB), checks that [`src/migrations`](src/migrations) matches the code and runs those migrations on an empty database (see [Changing the database's tables](docs/OPERATIONS.md#changing-the-databases-tables)). Pull requests run only these two jobs.
2. **infra**: deploys [`main.bicep`](main.bicep) to the `rg-cbc-website` resource group (Central US), then runs [`scripts/dedicated-collections.sh`](scripts/dedicated-collections.sh), which makes the database collections that Payload can't make itself. `main.bicep` has:
   - App Service (Linux, B1) running the Node.js app
   - Azure Cosmos DB for MongoDB (free tier), the site's database until it moves to PostgreSQL: 1000 RU/s shared by the first 25 collections, plus 400 RU/s (about $23 a month) for each past that: two today, GroupMe posts and the activity log, so about $46 a month (see [Adding a collection](docs/OPERATIONS.md#adding-a-collection))
   - Azure Database for PostgreSQL flexible server (Burstable B1ms, PostgreSQL 17, 32 GiB, about $18 a month), made once the `POSTGRES_ADMIN_PASSWORD` secret is set. The `DATABASE` variable says which of the two the site uses (see [Cosmos DB and PostgreSQL](docs/OPERATIONS.md#cosmos-db-and-postgresql) and [Moving to PostgreSQL](docs/OPERATIONS.md#moving-to-postgresql))
   - Azure Blob Storage for media uploads, and a second, public account for sermon recordings
   - A separate storage account for backups and logs, which the website has no key to, with 120-day immutability (see [Backups](docs/OPERATIONS.md#backups) for what that does and doesn't stop)
   - A Logic App that runs Payload's job queue every 5 minutes (scheduled publishing)
   - Email alerts for downtime, server errors and database load, and for the PostgreSQL server's CPU credits, storage and failed connections
3. **build**: `next build` in compile mode, so the build doesn't need the database. Pages are rendered on request.
4. **deploy**: zip-deploys Next.js's standalone output and checks that `/api/health` and `/admin` respond.

A second workflow, [`.github/workflows/backup.yml`](.github/workflows/backup.yml), backs up the database and media every night, and a third, [`.github/workflows/restore-drill.yml`](.github/workflows/restore-drill.yml), proves every month that those backups restore. A fourth, [`.github/workflows/move-database.yml`](.github/workflows/move-database.yml), is run by hand, once, to copy the site's content from Cosmos DB into PostgreSQL.

GitHub Actions signs in to Azure with OpenID Connect, so no Azure passwords are stored in GitHub. [`scripts/setup-azure.sh`](scripts/setup-azure.sh) sets up a new subscription and repository from nothing (see "Rebuilding from scratch" in [`docs/OPERATIONS.md`](docs/OPERATIONS.md)). The workflows need these repository settings:

- Secrets: `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `PAYLOAD_SECRET`, `PREVIEW_SECRET`, `CRON_SECRET`, `GROUPME_BOT_ID` once the church's GroupMe bot is made (see [GroupMe announcements](docs/OPERATIONS.md#groupme-announcements)), and `POSTGRES_ADMIN_PASSWORD` once the PostgreSQL server is wanted
- Variables: `AZURE_RESOURCE_GROUP`, `ALERT_EMAIL`, optionally `SITE_URL` once the site has a custom domain, `COSMOS_FREE_TIER` set to `false` if the subscription's Cosmos DB free tier is taken, and `DATABASE` set to `postgres` once the site has moved to PostgreSQL

Until `SITE_URL` is set, the site is built for its `azurewebsites.net` address, and [`next-sitemap.config.cjs`](next-sitemap.config.cjs) writes a `robots.txt` that disallows everything. Whatever `SITE_URL` says, [`next.config.ts`](next.config.ts) sends `X-Robots-Tag: noindex` from the `azurewebsites.net` hostname, so search engines only list the real domain.

Password-reset and form emails are sent from the church's Microsoft 365 mailbox `no-reply@colomabible.org`. The web app signs in to Microsoft Graph with its managed identity, so no email password or API key is stored anywhere. When running locally, emails are written to the log instead.

Changing `PAYLOAD_SECRET` signs every editor out. Rotate it if it may have leaked.

See [`docs/OPERATIONS.md`](docs/OPERATIONS.md) for rolling back, alerts, logs, restoring from backups, and what to do if the site is hacked. To report a security problem, see [`SECURITY.md`](SECURITY.md).

Sermons are at `/sermons`, with search by title, speaker, series, Bible passage and date, and a podcast feed at `/podcast.xml`. See [Sermons in `docs/OPERATIONS.md`](docs/OPERATIONS.md#sermons) for adding them, the podcast and importing the old archive.

Cosmos DB for MongoDB isn't fully MongoDB-compatible, so [`src/payload.config.ts`](src/payload.config.ts) turns on Payload's Cosmos DB compatibility options when `DATABASE_URL` points at Cosmos DB.
