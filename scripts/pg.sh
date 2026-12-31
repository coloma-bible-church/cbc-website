#!/usr/bin/env bash
# Runs a PostgreSQL client tool (psql, pg_dump or pg_restore) from a pinned PostgreSQL 17 image, against the
# database in PG_URL. The nightly backup and the restore drill use it on GitHub's runners, so there's nothing to install, and its version always matches the server's.
#
# The connection's details reach the tool in its environment, not on a command line, where other processes could
# read them. The container sees none of the runner's files but PG_DIR, if given, mounted as its working folder
# (/work); it runs as the caller's user, so what it writes there is theirs. Standard input is passed on, for SQL.
#
#   PG_URL=postgres://user:password@host[:port]/database[?sslmode=verify-full] [PG_DIR=<folder>] \
#     scripts/pg.sh psql -X -v ON_ERROR_STOP=1 -c 'select 1'
#
# Without PG_URL it connects nowhere, for what works on a file alone, like `pg_restore --list`.
set -euo pipefail
# PostgreSQL 17.12. Never older than the server, which Azure moves to new 17.x releases by itself: 17.11's pg_dump
# wrote a setting of 17.12's own into the dumps, which then couldn't be restored. The same image as the services in
# deploy.yml, deploy-staging.yml and backup.yml. Dependabot doesn't update it: refresh the digest in all four by
# hand, from `docker buildx imagetools inspect postgres:17-bookworm`.
image=postgres:17-bookworm@sha256:b05ed042e6779f57c6a9b67eb475035c254a7ac8b6dfb1280491aa5bd83da3b8

args=(
  --rm --interactive --network host
  --user "$(id -u):$(id -g)" --cap-drop ALL --security-opt no-new-privileges
  --read-only --tmpfs /tmp --env HOME=/tmp
)
if [ -n "${PG_URL:-}" ]; then
  re='^postgres(ql)?://([^:@/?]+):([^@/?]*)@([^:/?]+)(:([0-9]+))?/([^?]+)(\?(.*))?$'
  if [[ ! $PG_URL =~ $re ]]; then
    # Not the URL itself, which holds a password
    echo "PG_URL isn't a postgres://user:password@host/database URL" >&2
    exit 1
  fi
  # Percent-encoded characters, as in a password with symbols
  decode() { printf '%b' "${1//%/\\x}"; }
  PGUSER=$(decode "${BASH_REMATCH[2]}")
  PGPASSWORD=$(decode "${BASH_REMATCH[3]}")
  PGHOST=${BASH_REMATCH[4]}
  PGPORT=${BASH_REMATCH[6]:-5432}
  PGDATABASE=$(decode "${BASH_REMATCH[7]}")
  query=${BASH_REMATCH[9]:-}
  PGSSLMODE=prefer
  if [[ $query =~ (^|&)sslmode=([a-z-]+) ]]; then PGSSLMODE=${BASH_REMATCH[2]}; fi
  export PGUSER PGPASSWORD PGHOST PGPORT PGDATABASE PGSSLMODE
  # libpq's require doesn't check the server's certificate at all; verify-full does, and the host name, against
  # PGSSLROOTCERT. The image has no CA list of its own (the official Debian image purges ca-certificates, so
  # PGSSLROOTCERT=system finds nothing), so this mounts the runner's, which has the roots of Azure's PostgreSQL
  # certificates: DigiCert Global Root G2 and Microsoft RSA Root Certificate Authority 2017. PG_CA_BUNDLE
  # names another PEM file.
  if [ "$PGSSLMODE" = verify-full ]; then
    ca=${PG_CA_BUNDLE:-/etc/ssl/certs/ca-certificates.crt}
    if [ ! -r "$ca" ]; then
      echo "No CA list at $ca to verify the server's certificate; set PG_CA_BUNDLE to a PEM file" >&2
      exit 1
    fi
    PGSSLROOTCERT=/ca-bundle.crt
    export PGSSLROOTCERT
    args+=(--env PGSSLROOTCERT --volume "$ca:/ca-bundle.crt:ro")
  fi
  # On stderr, since a caller may be reading the tool's output; the runner reads both
  if [ -n "${GITHUB_ACTIONS:-}" ] && [ -n "$PGPASSWORD" ]; then echo "::add-mask::$PGPASSWORD" >&2; fi
  args+=(--env PGUSER --env PGPASSWORD --env PGHOST --env PGPORT --env PGDATABASE --env PGSSLMODE)
fi
if [ -n "${PG_DIR:-}" ]; then args+=(--volume "$PG_DIR:/work" --workdir /work); fi
exec docker run "${args[@]}" "$image" "$@"
