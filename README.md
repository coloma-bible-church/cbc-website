# Coloma Bible Church website

This is the source code for Coloma Bible Church's upcoming website.

Design work is in progress at https://www.figma.com/design/2IT4Lc1iTPImJCnFQwWJWo/

The current build is deployed at **<https://app-heedy36tgrl2q.azurewebsites.net>**, hidden from search engines until it moves to colomabible.org.

It's built with [Payload CMS](https://payloadcms.com) 3 and [Next.js](https://nextjs.org) 16. It started from the official [Payload Website Template](https://github.com/payloadcms/payload/blob/3.x/templates/website), whose posts, form builder, redirects and layout blocks have since given way to the church's own pages and sections (see [Pages in `docs/OPERATIONS.md`](docs/OPERATIONS.md#pages)).

## Local development

Requirements: Node.js 22 or newer (CI uses 24) and pnpm 12.

1. Copy the example environment file: `cp .env.example .env`
2. In `.env`, set `DATABASE_URL`. The simplest option is a local SQLite file: `DATABASE_URL=file:./db.db`. A `postgres://` connection string uses PostgreSQL, as production does: `docker run -d -p 5432:5432 -e POSTGRES_PASSWORD=dev postgres:17`, then `DATABASE_URL=postgres://postgres:dev@127.0.0.1:5432/cbc`. Payload creates that database and its tables itself, since it is on your computer; see [Changing the database's tables](docs/OPERATIONS.md#changing-the-databases-tables) before changing a collection.
3. Install and run: `pnpm install && pnpm dev`
4. Open <http://localhost:3000/admin> to create your first user, who becomes an admin.

Useful scripts:

| Command                   | What it does                                                                                    |
| ------------------------- | ----------------------------------------------------------------------------------------------- |
| `pnpm dev`                | Start the development server                                                                    |
| `pnpm lint`               | Run ESLint                                                                                      |
| `pnpm lint:spelling`      | Check that everything is in American English                                                    |
| `pnpm build:ci`           | Production build without a database (what CI runs)                                              |
| `pnpm test:int`           | Run the tests, each file on a throwaway SQLite database, or PostgreSQL with `TEST_DATABASE_URL` |
| `pnpm test:e2e`           | Browser tests, after `pnpm build:ci` and `pnpm exec playwright install --only-shell chromium`   |
| `pnpm generate:types`     | Regenerate `src/payload-types.ts` after changing a schema                                       |
| `pnpm generate:importmap` | Regenerate the admin import map after adding components                                         |

## Deployment

Every push to `main` deploys to Azure through [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml):

1. **checks**: Bicep lint, ESLint, American spelling (`pnpm lint:spelling`), Prettier, that the generated files (`src/payload-types.ts` and the admin import map) are up to date, a type-check and the tests (`pnpm test:int`, against a throwaway SQLite database). Alongside it, **Tests on PostgreSQL** runs the same tests on a throwaway PostgreSQL 17, checks that [`src/migrations`](src/migrations) matches the code and runs those migrations on an empty database (see [Changing the database's tables](docs/OPERATIONS.md#changing-the-databases-tables)). Also alongside, **Browser tests** builds the release and opens its main pages in Chromium (`tests/e2e`). Pull requests run only these three jobs.
2. **infra**: deploys [`main.bicep`](main.bicep) to the `rg-cbc-website` resource group (Central US), `main.bicep` has:
   - App Service (Linux, B1) running the Node.js app
   - Azure Database for PostgreSQL flexible server (Burstable B1ms, PostgreSQL 17, 32 GiB, about $18 a month), the site's database (see [PostgreSQL](docs/OPERATIONS.md#postgresql))
   - Azure Blob Storage for media uploads, and a second, public account for sermon recordings
   - A separate storage account for backups and logs, which the website has no key to, with 120-day immutability (see [Backups](docs/OPERATIONS.md#backups) for what that does and doesn't stop)
   - A Logic App that runs Payload's job queue every 5 minutes (scheduled publishing, and saving the weekly bulletin as a PDF on Sunday mornings)
   - Email alerts for downtime, server errors and database load, and for the PostgreSQL server's CPU credits, storage and failed connections
3. **build**: `next build` in compile mode, so the build doesn't need the database. Pages are rendered on request.
4. **deploy**: starts the build on the runner first (preflight), then zip-deploys Next.js's standalone output and checks that `/api/health`, `/admin/login` and `/` answer 200, going back to the last good build if they don't (see [Deploying and rolling back](docs/OPERATIONS.md#deploying-and-rolling-back)).

A second workflow, [`.github/workflows/backup.yml`](.github/workflows/backup.yml), backs up the database and media every night, and a third, [`.github/workflows/restore-drill.yml`](.github/workflows/restore-drill.yml), proves every month that those backups restore.

A fourth, [`.github/workflows/deploy-staging.yml`](.github/workflows/deploy-staging.yml), puts any branch or pull request on the **staging site**, a test copy of the website in its own resource group (about $30 a month), when someone runs it: `gh workflow run "Deploy to staging" --ref main -f ref=<branch>`. With `-f refresh_data=true` it first gives the staging site the newest nightly backup's content, with people's details taken out, so a change to the database's tables can be tried on real data before it's merged. Editors sign in there with their own accounts, copied without their passwords: each asks the staging site for a password reset, the only email it sends. It posts nothing to GroupMe, reads nothing from Google, keeps search engines away and says on every page what it is. [`scripts/setup-staging.sh`](scripts/setup-staging.sh) sets it up; see [Staging](docs/OPERATIONS.md#staging) for signing in, its test accounts, what's switched off and how to take it down.

GitHub Actions signs in to Azure with OpenID Connect, so no Azure passwords are stored in GitHub. [`scripts/setup-azure.sh`](scripts/setup-azure.sh) sets up a new subscription and repository from nothing (see "Rebuilding from scratch" in [`docs/OPERATIONS.md`](docs/OPERATIONS.md)). The workflows need these repository settings:

- Secrets: `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `PAYLOAD_SECRET`, `PREVIEW_SECRET`, `CRON_SECRET`, `POSTGRES_ADMIN_PASSWORD`, `AZURE_DRILL_CLIENT_ID` (for the restore drill, set by `scripts/setup-azure.sh`), `GROUPME_BOT_ID` once the church's GroupMe bot is made (see [GroupMe announcements](docs/OPERATIONS.md#groupme-announcements)), and `GOOGLE_BULLETIN_DOC`, the bulletin Doc's id (see [Google](docs/OPERATIONS.md#google))
- Variables: `AZURE_RESOURCE_GROUP`, `ALERT_EMAIL`, `AZURE_DRILL_RESOURCE_GROUP` and `AZURE_BACKUP_ACCOUNT` (for the restore drill, set by `scripts/setup-azure.sh`), optionally `SITE_URL` once the site has a custom domain, `GOOGLE_AUDIENCE`, `GOOGLE_WORKLOAD_PROVIDER` and `GOOGLE_SERVICE_ACCOUNT` for signing in to Google, and `GOOGLE_CALENDAR_ID`, the events calendar's id (see [Google](docs/OPERATIONS.md#google))
- For the staging site, in the GitHub environment `staging`, set by `scripts/setup-staging.sh`: secrets `AZURE_STAGING_CLIENT_ID`, `STAGING_PAYLOAD_SECRET`, `STAGING_PREVIEW_SECRET`, `STAGING_CRON_SECRET`, `STAGING_POSTGRES_ADMIN_PASSWORD`, `STAGING_ADMIN_PASSWORD` and `STAGING_EDITOR_PASSWORD`; and the repository variables `STAGING_RESOURCE_GROUP` and, once it has a domain of its own, `STAGING_SITE_URL`

Search engines are let in only at the church's real addresses, `colomabible.org` and `www.colomabible.org`, listed in [`search-hosts.json`](search-hosts.json). At any other hostname (`preview.`, `staging.`, `azurewebsites.net`), [`next.config.ts`](next.config.ts) sends `X-Robots-Tag: noindex`; a build for any other `SITE_URL` (none set, so far) and the staging site also get a `robots.txt` that disallows everything ([`next-sitemap.config.cjs`](next-sitemap.config.cjs)). Setting `SITE_URL` to one of the real addresses and redeploying opens the site to search engines. See [the launch steps](docs/OPERATIONS.md#the-live-sites-domain).

Password-reset emails and the Contact page's messages are sent from the church's Microsoft 365 mailbox `no-reply@colomabible.org`. The web app signs in to Microsoft Graph with its managed identity, so no email password or API key is stored anywhere. When running locally, emails are written to the log instead.

The weekly bulletin and the events calendar come from the church's Google account, which the web app reads with the same managed identity, through Google's workload identity federation, so no Google key is stored anywhere either. Locally, Google is switched off: upload bulletins in the admin by hand.

Changing `PAYLOAD_SECRET` signs every editor out. Rotate it if it may have leaked.

See [`docs/OPERATIONS.md`](docs/OPERATIONS.md) for rolling back, alerts, logs, restoring from backups, and what to do if the site is hacked. To report a security problem, see [`SECURITY.md`](SECURITY.md).

Sermons are at `/sermons`, with search by title, speaker, series, Bible passage and date, and a podcast feed at `/podcast.xml`. See [Sermons in `docs/OPERATIONS.md`](docs/OPERATIONS.md#sermons) for adding them, the podcast and importing the old archive.
