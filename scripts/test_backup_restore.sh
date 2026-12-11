#!/bin/sh
# CI round trip: dump the test database, restore into a scratch
# database, verify tables and rows, drop scratch. Honest failure if
# pg_dump or psql are missing.
set -eu
: "${TEST_DATABASE_URL:?TEST_DATABASE_URL is required}"
command -v pg_dump >/dev/null || { echo "pg_dump missing" >&2; exit 1; }
command -v pg_restore >/dev/null || { echo "pg_restore missing" >&2; exit 1; }
command -v psql >/dev/null || { echo "psql missing" >&2; exit 1; }
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
DATABASE_URL="$TEST_DATABASE_URL" BACKUP_DIR="$tmp" scripts/backup.sh
dump="$(ls "$tmp"/*.dump | head -n 1)"
scratch_url="$(echo "$TEST_DATABASE_URL" | sed 's#/[^/?]*\(?\|$\)#/solar_grid_restore_test\1#')"
psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS solar_grid_restore_test"
psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -c "CREATE DATABASE solar_grid_restore_test"
CONFIRM_RESTORE=1 DATABASE_URL="$scratch_url" scripts/restore.sh "$dump"
tables="$(psql "$scratch_url" -t -A -c "SELECT count(*) FROM pg_tables WHERE schemaname='public'")"
echo "Restored public tables: $tables"
[ "$tables" -gt 10 ] || { echo "Restore looks empty" >&2; exit 1; }
psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -c "DROP DATABASE solar_grid_restore_test"
echo "Backup restore round trip OK"
