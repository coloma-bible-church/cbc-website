#!/usr/bin/env bash
# Gives the staging site its two test accounts (docs/OPERATIONS.md, "Staging"), or puts them back as they should
# be: an admin, staging-admin@example.test, and an editor with the Pages, Sermons and Office roles,
# staging-editor@example.test, with the passwords in STAGING_ADMIN_PASSWORD and STAGING_EDITOR_PASSWORD (the
# staging environment's secrets of those names, which scripts/setup-staging.sh sets). Each is signed out, unlocked
# and given just its roles. The "Deploy to staging" workflow runs it on every deploy, before the branch's build
# starts: a data refresh leaves only the live site's accounts, without their passwords (scripts/staging-sanitize.sql),
# and new passwords from setup-staging.sh --new-passwords take effect at the next deploy. They're for the deploy's
# own sign-in check and for testers; everyone else signs in with their own account, after asking the staging site
# for a password reset.
#
# The editor also gets the old Editor role, for a branch from before roles combined, which knows only that; a
# role the database doesn't know yet (before that change's migration has run on it) is left out.
#
#   PG_URL=<the staging site's DATABASE_URL> STAGING_ADMIN_PASSWORD=... STAGING_EDITOR_PASSWORD=... \
#     bash scripts/staging-accounts.sh
#
# Straight into the database, hashed as Payload 3 hashes passwords (PBKDF2-SHA256, 600,000 rounds, as the restore
# drill's temporary admin is), so nothing runs Payload where the passwords are. They reach Node in its
# environment and the SQL reaches psql on its standard input: never a command line, where other processes on the
# runner could read them. Refuses any database but the staging site's.
set -euo pipefail
: "${PG_URL:?Set PG_URL to the staging database URL}"
if [ -z "${STAGING_ADMIN_PASSWORD:-}" ] || [ -z "${STAGING_EDITOR_PASSWORD:-}" ]; then
  echo "STAGING_ADMIN_PASSWORD or STAGING_EDITOR_PASSWORD is empty: run scripts/setup-staging.sh" >&2
  exit 1
fi
# The staging site's server is pg-staging-<unique> (main.bicep); a percent-encoded password can't hold an @
if [[ ! $PG_URL =~ @pg-staging-[a-z0-9]+\. ]]; then
  echo "PG_URL isn't the staging site's database (pg-staging-…), so no accounts were changed" >&2
  exit 1
fi

sql=$(node <<'JS'
const { pbkdf2Sync, randomBytes } = require('crypto')
const accounts = [
  { email: 'staging-admin@example.test', name: 'Staging Admin', roles: ['admin'], password: process.env.STAGING_ADMIN_PASSWORD },
  { email: 'staging-editor@example.test', name: 'Staging Editor', roles: ['pages', 'sermons', 'office', 'editor'], password: process.env.STAGING_EDITOR_PASSWORD },
]
const lines = ['begin;']
for (const { email, name, roles, password } of accounts) {
  // As Payload's generatePasswordSaltHash: the salt's hex is what's hashed with
  const salt = randomBytes(32).toString('hex')
  const hash = `pbkdf2-sha256-v1:${pbkdf2Sync(password, salt, 600000, 32, 'sha256').toString('hex')}`
  // Every value is a fixed string or hex, so quoting them is enough
  const values = roles.map((role, i) => `(${i + 1}, '${role}')`).join(', ')
  lines.push(`
with account as (
  insert into users (email, name, hash, salt, login_attempts)
  values ('${email}', '${name}', '${hash}', '${salt}', 0)
  on conflict (email) do update set
    name = excluded.name, hash = excluded.hash, salt = excluded.salt, login_attempts = 0,
    lock_until = null, reset_password_token = null, reset_password_expiration = null,
    updated_at = now()
  returning id
), signed_out as (
  delete from users_sessions where _parent_id in (select id from account)
), old_roles as (
  delete from users_roles where parent_id in (select id from account)
)
insert into users_roles ("order", parent_id, value)
select wanted.place, account.id, wanted.role::enum_users_roles
from account, (values ${values}) as wanted (place, role)
where wanted.role in (select unnest(enum_range(null::enum_users_roles))::text);`)
}
lines.push('commit;')
process.stdout.write(lines.join('\n') + '\n')
JS
)
bash "$(dirname "$0")/pg.sh" psql -X -q -v ON_ERROR_STOP=1 <<<"$sql"
echo "The staging site's test accounts are ready: staging-admin@example.test (Admin) and staging-editor@example.test (Pages, Sermons and Office)"
