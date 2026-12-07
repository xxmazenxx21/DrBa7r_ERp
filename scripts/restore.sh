#!/usr/bin/env bash
# Restore a backup (Week 6 Task 8) - Docker / development.
#
#   scripts/restore.sh backups/drba7r-2026-12-08-0300.dump
#
# Run it from the project folder (where docker-compose.yml is). It REPLACES the
# whole database of `docker compose` with the backup file:
#   1. checks the file (pg_restore --list) - nothing is changed if it is bad,
#   2. asks you to type YES,
#   3. a safety dump of the CURRENT database first:
#      backups/safety-before-restore-YYYY-MM-DD-HHMMSS.dump (never deleted by
#      the retention: it is not a drba7r-YYYY-MM-DD-HHmm.dump name),
#   4. docker compose stop api,
#   5. drop + create the database, pg_restore --no-owner (one transaction:
#      if anything fails nothing is half restored),
#   6. docker compose start api (its start runs the migrations, so an older
#      backup is brought up to date) and waits for GET /health.
# Then open GET /accounts/integrity as the admin: it must say ok: true.
#
# pg_dump / pg_restore / psql are the ones INSIDE the db container
# (postgres:17), the same version as the server. The Windows install has its
# own restore.ps1 (Task 9).
set -euo pipefail

if [ $# -ne 1 ]; then
  echo "Usage: scripts/restore.sh <file.dump>" >&2
  exit 1
fi
FILE="$1"
if [ ! -f "$FILE" ]; then
  echo "File not found: $FILE" >&2
  exit 1
fi

cd "$(dirname "$0")/.."

if ! docker compose ps --status running --services | grep -qx db; then
  echo "The db service is not running: start it with 'docker compose up -d db'." >&2
  exit 1
fi

# `docker compose exec` reads stdin: every call that needs no input gets
# </dev/null, so the YES typed (or piped) below reaches `read`.
DB_USER=$(docker compose exec -T db sh -c 'printf %s "$POSTGRES_USER"' </dev/null)
DB_NAME=$(docker compose exec -T db sh -c 'printf %s "$POSTGRES_DB"' </dev/null)
API_PORT=${API_PORT:-$(grep -E '^API_PORT=' .env 2>/dev/null | tail -n1 | cut -d= -f2 || true)}
API_PORT=${API_PORT:-3000}
IN_CONTAINER=/tmp/drba7r-restore.dump

echo "1/6 Checking $FILE ..."
docker compose cp "$FILE" "db:$IN_CONTAINER" >/dev/null
if ! COUNT=$(docker compose exec -T db pg_restore --list "$IN_CONTAINER" </dev/null | grep -cv '^;'); then
  echo "This is not a backup pg_restore can read: nothing was changed." >&2
  docker compose exec -T db rm -f "$IN_CONTAINER" </dev/null
  exit 1
fi
echo "    OK ($COUNT items)."

echo
echo "2/6 This REPLACES the whole database \"$DB_NAME\" with $FILE."
echo "    Everything entered after that backup is lost (a safety dump is taken first)."
printf '    Type YES to continue: '
read -r ANSWER || ANSWER=""
if [ "$ANSWER" != "YES" ]; then
  echo
  echo "Cancelled: nothing was changed."
  docker compose exec -T db rm -f "$IN_CONTAINER" </dev/null
  exit 1
fi

mkdir -p backups
SAFETY="backups/safety-before-restore-$(date +%Y-%m-%d-%H%M%S).dump"
echo "3/6 Safety dump of the current database -> $SAFETY"
docker compose exec -T db pg_dump --format=custom --no-owner -U "$DB_USER" -d "$DB_NAME" </dev/null > "$SAFETY"
docker compose exec -T db pg_restore --list < "$SAFETY" >/dev/null
echo "    OK ($(wc -c < "$SAFETY") bytes)."

echo "4/6 Stopping the api ..."
docker compose stop api

echo "5/6 Drop + create \"$DB_NAME\", then pg_restore --no-owner ..."
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U "$DB_USER" -d postgres \
  -c "DROP DATABASE IF EXISTS \"$DB_NAME\" WITH (FORCE)" \
  -c "CREATE DATABASE \"$DB_NAME\"" </dev/null
if ! docker compose exec -T db pg_restore --no-owner --exit-on-error --single-transaction \
     -U "$DB_USER" -d "$DB_NAME" "$IN_CONTAINER" </dev/null; then
  echo >&2
  echo "pg_restore FAILED: the database is empty now. Restore the safety dump:" >&2
  echo "  scripts/restore.sh $SAFETY" >&2
  exit 1
fi
docker compose exec -T db rm -f "$IN_CONTAINER" </dev/null

echo "6/6 Starting the api (migrations run on start) ..."
docker compose start api
for _ in $(seq 1 60); do
  if curl -fsS "http://localhost:$API_PORT/health" >/dev/null 2>&1; then
    echo "    GET /health: $(curl -fsS "http://localhost:$API_PORT/health")"
    break
  fi
  sleep 2
done

echo
echo "Restored $FILE."
echo "Now open GET http://localhost:$API_PORT/accounts/integrity as the admin: it must say \"ok\": true."
echo "(The safety dump of the database before the restore: $SAFETY)"
