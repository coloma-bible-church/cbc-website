#!/usr/bin/env bash
# Runs a PostgreSQL client tool (psql, pg_dump or pg_restore) from the official PostgreSQL 17 image, against the
# database in PG_URL. The nightly backup and the restore drill use it on GitHub's runners, so there's nothing to
# install, and its version is never behind the server's.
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
# The newest PostgreSQL 17, the server's major version (main.bicep), and not pinned to a digest as other tools are.
# Azure moves the server to new 17.x releases by itself, and the tools must never be older: 17.11's pg_dump wrote a
# setting of 17.12's own into the dumps, which then couldn't be restored, so for a week there were no backups. A
# release reaches this image well before Azure. The workflows' own throwaway servers use the same.
image=postgres:17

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
# A computer that has run this before may hold an older one
docker pull --quiet "$image" >/dev/null 2>&1 || echo "Couldn't ask for the newest $image, so using the one here" >&2
exec docker run "${args[@]}" "$image" "$@"
