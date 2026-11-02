#!/usr/bin/env bash
# The one-off move from Cosmos DB to PostgreSQL (.github/workflows/move-database.yml; "Moving to
# PostgreSQL" in docs/OPERATIONS.md): makes the PostgreSQL database's tables with Payload's migrations,
# checks the database is empty, then copies everything from Cosmos DB into it with
# scripts/copy-mongo-to-postgres.ts, which checks its copy and fails if anything doesn't match.
#
# Payload and the copier run in a container, as the deploy's preflight runs a new build
# (scripts/preflight.sh): it sees only the copier's folder and the settings, not the runner's files (the
# job's Azure sign-in, GitHub tokens, the tools later steps run), processes or environment. So no npm
# package in it can reach any of those, though the job has signed in to Azure. It reaches the
# databases over the network, like the site.
#
#   <settings JSON> | bash scripts/move-database.sh <copier.tgz>
#
# The settings are the web app's own, as `az webapp config appsettings list -o json` lists them, but
# with DATABASE_URL the PostgreSQL database and MONGO_URL the Cosmos DB one. The package is the
# repository with its node_modules, made by the workflow's prepare job. With START_OVER=true, it first
# empties the PostgreSQL database (scripts/empty-postgres.sql), for a move that stopped partway.
#
# Every setting but a few known to be public is masked in the log before anything is printed, as in
# the preflight. The output is shown with email addresses and failed queries' values hidden, since an
# error could quote the content, and the repository's logs may be public.
set -euo pipefail
tarball=${1:?usage: move-database.sh <copier.tgz>, with the settings JSON on stdin}
here=$(cd "$(dirname "$0")" && pwd)
settings_json=$(cat)
# The preflight's image: Node 24 on Debian, as App Service runs the site
image=node:24-bookworm-slim@sha256:c86ecead9e55a5210ac1727de38a4ca840bf03dcaf34dc9749addbf383b1920c

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
settings="$work/settings.json"
# As in scripts/preflight.sh: prints the values to mask, one per line, and writes the settings to the
# file named. Captured first, so a failure stops the script before anything could be printed unmasked.
secrets=$(node -e '
  const fs = require("fs")
  let settings
  try {
    settings = JSON.parse(fs.readFileSync(0, "utf8"))
  } catch {
    // Not the error itself, which would quote the settings
    console.error("The settings could not be read as JSON")
    process.exit(1)
  }
  const PUBLIC = /^(NEXT_PUBLIC_SERVER_URL|NEXT_TELEMETRY_DISABLED|ALLOW_FIRST_USER|AZURE_\w+_CONTAINER_NAME|AZURE_\w+_BASEURL)$/
  const found = new Set()
  const env = {}
  for (const { name, value } of settings) {
    if (/^(WEBSITES?_|SCM_)/.test(name)) continue
    env[name] = value ?? ""
    if (!value || PUBLIC.test(name)) continue
    found.add(value)
    for (const [, password] of value.matchAll(/:\/\/[^:/@]+:([^@]+)@/g)) {
      found.add(password)
      try { found.add(decodeURIComponent(password)) } catch {}
    }
    for (const [, key] of value.matchAll(/AccountKey=([^;]+)/g)) found.add(key)
  }
  fs.writeFileSync(process.argv[1], JSON.stringify(env), { mode: 0o600 })
  for (const secret of found) console.log(secret)
' "$settings" <<<"$settings_json")
while IFS= read -r secret; do
  if [ -n "$secret" ]; then echo "::add-mask::$secret"; fi
done <<<"$secrets"

setting() {
  node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))[process.argv[2]] ?? "")' \
    "$settings" "$1"
}
pg_url=$(setting DATABASE_URL)
case "$pg_url" in
  postgres://* | postgresql://*) ;;
  *) echo "::error::DATABASE_URL in the settings isn't a PostgreSQL database" >&2; exit 1 ;;
esac
case "$(setting MONGO_URL)" in
  mongodb://* | mongodb+srv://*) ;;
  *) echo "::error::MONGO_URL in the settings isn't a MongoDB database" >&2; exit 1 ;;
esac

mkdir "$work/app"
tar -xzf "$tarball" -C "$work/app"
if [ ! -f "$work/app/scripts/copy-mongo-to-postgres.ts" ]; then
  echo "::error::The package has no scripts/copy-mongo-to-postgres.ts" >&2
  exit 1
fi
# Loads the settings into Payload's environment as it starts, so they're never on a command line or
# in the container's own description
cat >"$work/load-settings.cjs" <<'JS'
Object.assign(process.env, JSON.parse(require('fs').readFileSync('/run/move/settings.json', 'utf8')))
JS

# Hides the values a failed query lists (after "params:" in its message, or as a "params" list in
# the logger's account of the error, one value a line), email addresses, and long hex strings such as
# password hashes. The copier itself prints only counts.
redact() {
  awk '
    skip { if ($0 ~ /^[[:space:]]*\],?[[:space:]]*$/) skip = 0; next }
    /"params":[[:space:]]*\[/ {
      closed = ($0 ~ /\]/)
      sub(/\[.*/, "[hidden]")
      print; fflush()
      if (!closed) skip = 1
      next
    }
    { print; fflush() }
  ' | sed -u -E \
    -e 's/(params:).*/\1 [hidden]/' \
    -e 's/[[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,}/[email]/g' \
    -e 's/[[:xdigit:]]{32,}/[hex]/g'
}
# Runs Payload's command line (as `pnpm payload ...` would) in the container. Its folder is the only
# thing it can write, besides a scratch /tmp; it has no Linux capabilities and can't gain any. As in
# production (NODE_ENV): otherwise Payload starts writing src/payload-types.ts in the background
# each time it starts.
payload() {
  docker run --rm \
    --user "$(id -u):$(id -g)" --cap-drop ALL --security-opt no-new-privileges \
    --read-only --tmpfs /tmp --pids-limit 512 \
    --volume "$work/app:/app" --workdir /app \
    --volume "$settings:/run/move/settings.json:ro" \
    --volume "$work/load-settings.cjs:/run/move/load-settings.cjs:ro" \
    --env HOME=/tmp --env NODE_ENV=production \
    "$image" node --no-deprecation --require /run/move/load-settings.cjs node_modules/payload/bin.js "$@" \
    2>&1 | redact
}
sql() { PG_URL=$pg_url bash "$here/pg.sh" psql -X -q -t -A -v ON_ERROR_STOP=1 "$@"; }

if [ "${START_OVER:-}" = true ]; then
  echo "Emptying the PostgreSQL database first, as asked"
  sql <"$here/empty-postgres.sql"
fi

echo "Making the tables, with the migrations in src/migrations"
payload migrate

# Rows in any table but the migrations' own record
rows=$(sql -c "select coalesce(sum((xpath('/row/c/text()', query_to_xml(
    format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text::bigint), 0)
  from information_schema.tables
  where table_schema = 'public' and table_type = 'BASE TABLE' and table_name <> 'payload_migrations'")
if [ "$rows" != 0 ]; then
  echo "::error::The PostgreSQL database isn't empty: it has $rows rows already. If an earlier move" \
    "stopped partway, run the workflow again with \"Start over\" ticked." >&2
  exit 1
fi

echo "Copying everything from Cosmos DB"
# Its flags go after `--`, which `payload run` passes on to the script. The database is named here
# as well as in MONGO_URL, so the copier never has to find it in a connection string.
set +e
payload run scripts/copy-mongo-to-postgres.ts -- --mongo-database cbc | tee "$work/copy.log"
code=${PIPESTATUS[0]}
set -e
# The copier's exit codes (scripts/copy-mongo-to-postgres.ts): 0 copied; 5 copied, but without
# the search results, which the admin can make again; anything else, nothing was kept
case "$code" in
  0) ;;
  5)
    echo "::warning::Everything is copied, but the site's search results aren't: once the site uses" \
      "PostgreSQL, make them again in the admin (Search, then Reindex)."
    ;;
  *)
    echo "::error::The copy stopped, or what it copied doesn't match Cosmos DB (above), so nothing was" \
      "kept. The site still runs on Cosmos DB, unchanged. Fix the cause, then run the workflow again" \
      "with \"Start over\" ticked." >&2
    exit 1
    ;;
esac
if grep -q '^Added in MongoDB during the copy' "$work/copy.log"; then
  echo "::warning::Visitors or the site added a few things to Cosmos DB during the copy, which aren't" \
    "in PostgreSQL: see \"Added in MongoDB during the copy\" above. Fine for a rehearsal; the copy" \
    "for real pauses changes on the site first."
fi
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    echo "Everything is copied from Cosmos DB into PostgreSQL. The copier said:"
    echo '```'
    tail -n 60 "$work/copy.log"
    echo '```'
    echo 'Next, as "Moving to PostgreSQL" in docs/OPERATIONS.md says: after the rehearsal, back up' \
      'this copy and run the restore drill on it; after the copy for real, `gh variable set DATABASE' \
      '--body postgres`, then `gh workflow run "Deploy to Azure"`, which also ends the pause on' \
      'changes to the site.'
  } >>"$GITHUB_STEP_SUMMARY"
fi
