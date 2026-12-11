#!/bin/sh
# Timestamped pg_dump. Uses DATABASE_URL, never echoes secrets.
set -eu
: "${DATABASE_URL:?DATABASE_URL is required}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
mkdir -p "$BACKUP_DIR"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
out="$BACKUP_DIR/solarvend-$stamp.dump"
pg_dump --format=custom --no-owner --file="$out" "$DATABASE_URL"
echo "Backup written: $out"
