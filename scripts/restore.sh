#!/bin/sh
# Restore a backup dump into DATABASE_URL. Destructive, requires
# CONFIRM_RESTORE=1. Stop api, ingest, and worker first.
set -eu
: "${DATABASE_URL:?DATABASE_URL is required}"
if [ "${CONFIRM_RESTORE:-}" != "1" ]; then
  echo "Refusing: set CONFIRM_RESTORE=1 to restore (destructive)" >&2
  exit 1
fi
dump="${1:?Usage: CONFIRM_RESTORE=1 scripts/restore.sh <dump-file>}"
pg_restore --clean --if-exists --no-owner --dbname="$DATABASE_URL" "$dump"
echo "Restore complete from $dump"
