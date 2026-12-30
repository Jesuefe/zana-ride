#!/usr/bin/env bash
# Pull-based backend deploy for the PRODUCTION server (the dedicated Zana VPS).
# Every 2 minutes: if backend/ changed on main, back up the database and the
# running source, copy the changed files into the app folder, rebuild the API,
# wait for it to be healthy and roll back if it is not. Needs no GitHub secrets.
#
# It copies changed files one by one (never docker-compose.yml or .env), exactly
# like the manual deploy it replaces, so server-only settings are never touched.
#   DRY=1 zana-autodeploy-prod.sh   -> only prints what it would do
set -uo pipefail
exec 9>/var/lock/zana-autodeploy.lock
flock -n 9 || exit 0

SRC=/root/zana-ride-sync
APP=/root/zana-api-package
STATE=/var/lib/zana-deploy
LOG=/var/log/zana-autodeploy.log
BK=/root/zana-backups
DRY=${DRY:-0}
mkdir -p "$STATE" "$BK"
log() { echo "$(date -Is) $*" >> "$LOG"; [ "$DRY" = 1 ] && echo "$*"; }

cd "$SRC" || exit 1
git fetch -q origin main || { log "fetch failed"; exit 0; }
NEW=$(git rev-parse origin/main)
# First run: whatever is checked out now is what the last manual deploy shipped.
[ -f "$STATE/deployed" ] || { [ "$DRY" = 1 ] || git rev-parse HEAD > "$STATE/deployed"; }
OLD=$(cat "$STATE/deployed" 2>/dev/null || git rev-parse HEAD)
[ "$NEW" = "$OLD" ] && exit 0
[ "$(cat "$STATE/failed" 2>/dev/null)" = "$NEW" ] && exit 0   # a commit that already failed is not retried

if ! git cat-file -e "$OLD" 2>/dev/null; then log "last deployed commit $OLD unknown; stopping"; exit 0; fi
CHANGED=$(git diff --name-status "$OLD" "$NEW" -- backend/ | grep -v -E '(^|/)docker-compose\.ya?ml$|(^|/)\.env')
if [ -z "$CHANGED" ]; then
  log "no backend change in $NEW; marking as deployed"
  [ "$DRY" = 1 ] || { git merge -q --ff-only origin/main; echo "$NEW" > "$STATE/deployed"; }
  exit 0
fi
SUBJECT=$(git log -1 --format=%s "$NEW")
log "deploying $NEW: $SUBJECT"
if [ "$DRY" = 1 ]; then echo "$CHANGED" | head -50; exit 0; fi

git merge -q --ff-only origin/main || { log "cannot fast-forward; stopping"; exit 0; }

TS=$(date +%Y%m%d-%H%M%S)
tar czf "$BK/deploy-src-$TS.tgz" -C "$APP" --ignore-failed-read src prisma assets package.json package-lock.json Dockerfile 2>/dev/null
docker exec zana-api-package-postgres-1 pg_dump -U zana -Fc zana_db > "$BK/deploy-db-$TS.dump" \
  || { log "database backup failed; not deploying"; rm -f "$BK/deploy-db-$TS.dump"; exit 0; }
ls -1t "$BK"/deploy-db-*.dump 2>/dev/null | tail -n +8 | xargs -r rm -f
ls -1t "$BK"/deploy-src-*.tgz 2>/dev/null | tail -n +8 | xargs -r rm -f

# Copy added/changed files; remove deleted ones.
while IFS=$'\t' read -r status f1 f2; do
  case "$status" in
    D) rm -f "$APP/${f1#backend/}" ;;
    R*) rm -f "$APP/${f1#backend/}"; mkdir -p "$APP/$(dirname "${f2#backend/}")"; cp "$SRC/$f2" "$APP/${f2#backend/}" ;;
    *) mkdir -p "$APP/$(dirname "${f1#backend/}")"; cp "$SRC/$f1" "$APP/${f1#backend/}" ;;
  esac
done <<< "$CHANGED"

cd "$APP"
if docker compose build api >> "$LOG" 2>&1; then
  for c in $(docker ps -a --format '{{.Names}}' | grep -E 'zana-api-package-api-1$'); do docker rm -f "$c" >/dev/null; done
  docker compose up -d api >> "$LOG" 2>&1
else
  log "build failed; production left on the old version"
  # restore the old files so the folder matches what is running
  rm -rf "$APP/src" "$APP/prisma" "$APP/assets"; tar xzf "$BK/deploy-src-$TS.tgz" -C "$APP"
  echo "$NEW" > "$STATE/failed"; echo "$NEW" > "$STATE/deployed"; exit 0
fi

ok=0
for i in $(seq 1 60); do
  sleep 5
  if curl -fsS -m 5 -o /dev/null http://127.0.0.1:4000/api/v1/health; then ok=1; break; fi
done
if [ $ok = 1 ]; then
  echo "$NEW" > "$STATE/deployed"; rm -f "$STATE/failed"
  log "deployed $NEW"
else
  log "health check failed; rolling back"
  rm -rf "$APP/src" "$APP/prisma" "$APP/assets"; tar xzf "$BK/deploy-src-$TS.tgz" -C "$APP"
  docker compose build api >> "$LOG" 2>&1
  for c in $(docker ps -a --format '{{.Names}}' | grep -E 'zana-api-package-api-1$'); do docker rm -f "$c" >/dev/null; done
  docker compose up -d api >> "$LOG" 2>&1
  echo "$NEW" > "$STATE/failed"; echo "$NEW" > "$STATE/deployed"
  log "rolled back; database backup: $BK/deploy-db-$TS.dump"
fi
