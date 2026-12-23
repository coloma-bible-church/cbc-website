// The site the browser tests visit (playwright.config.ts): a scratch SQLite database, filled by
// seed.ts, and the site built by `pnpm build:ci` served on top of it. Nothing outside this computer
// is used. E2E_RELEASE names a release folder (scripts/assemble-release.sh) to serve, as CI does;
// without it, `next start` serves the build in .next.
import { execSync, spawnSync } from 'child_process'
import { cpSync, existsSync, mkdirSync, rmSync } from 'fs'
import os from 'os'
import path from 'path'

const port = process.env.E2E_PORT
const release = process.env.E2E_RELEASE && path.resolve(process.env.E2E_RELEASE)

const scratch = path.join(os.tmpdir(), 'cbc-e2e')
rmSync(scratch, { recursive: true, force: true })
mkdirSync(scratch)
// What an earlier run's site cached: what it read from its database, and the sizes it made of
// photos, which would hide a photo that has since gone missing
for (const cache of ['fetch-cache', 'images']) {
  rmSync(path.join(release || '.', '.next/cache', cache), { recursive: true, force: true })
}

const env = {
  ...process.env,
  DATABASE_URL: `file:${path.join(scratch, 'e2e.db')}`,
  PAYLOAD_SECRET: 'e2e-only',
  PREVIEW_SECRET: 'e2e-only',
  CRON_SECRET: 'e2e-only',
  // The database has no accounts, so a test that signs in makes the first (soundBrowser.e2e.spec.ts)
  ALLOW_FIRST_USER: 'true',
  NEXT_PUBLIC_SERVER_URL: `http://localhost:${port}`,
  NEXT_TELEMETRY_DISABLED: '1',
  PORT: port,
  // A release's server.js listens on HOSTNAME, which Linux sets to the computer's name
  HOSTNAME: '0.0.0.0',
}
// Empty rather than unset, so a developer's .env can't switch them on
for (const name of [
  'AZURE_STORAGE_CONNECTION_STRING',
  'AZURE_AUDIO_CONNECTION_STRING',
  'MEDIA_PUBLIC_URL',
  'GOOGLE_CALENDAR_ID',
  'GOOGLE_CALENDAR_API_KEY',
  'GOOGLE_BULLETIN_DOC',
  'GROUPME_BOT_ID',
  'SITE_ENVIRONMENT',
]) {
  env[name] = ''
}

execSync('pnpm payload run tests/e2e/seed.ts', { env, stdio: 'inherit' })

// The seeded files, where the release looks for uploads
if (release) {
  for (const folder of ['public/media', 'public/sermon-audio', 'public/bulletins']) {
    if (existsSync(folder)) cpSync(folder, path.join(release, folder), { recursive: true })
  }
}

const server = release ? ['server.js'] : [path.resolve('node_modules/next/dist/bin/next'), 'start']
const { status } = spawnSync(process.execPath, server, {
  cwd: release || undefined,
  env,
  stdio: 'inherit',
})
process.exit(status ?? 1)
