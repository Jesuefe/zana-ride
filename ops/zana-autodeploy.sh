#!/usr/bin/env bash
# Pull-based backend deploy. Every 2 minutes: if backend/ or ops/ changed on
# main, typecheck, back up, deploy, wait for health, and roll back + alert if
# the new build doesn't come up. No GitHub secrets or SSH keys needed.
set -uo pipefail
exec 9>/var/lock/zana-autodeploy.lock
flock -n 9 || exit 0

SRC=/root/zana-deploy-src
APP=/root/zana-api-package
STATE=/var/lib/zana-deploy
LOG=/var/log/zana-autodeploy.log
ALERT_TO="${ZANA_ALERT_TO:-$(cat /etc/zana/alert-to 2>/dev/null || echo admin@zanaride.rw)}"
mkdir -p "$STATE"
log() { echo "$(date -Is) $*" >> "$LOG"; }
mailto() { printf "From: Zana Deploy <noreply@zanaride.rw>\nTo: %s\nSubject: %s\nAuto-Submitted: auto-generated\n\n%b\n" "$ALERT_TO" "$1" "$2" | /usr/sbin/sendmail -t -f noreply@zanaride.rw || true; }

[ -d "$SRC/.git" ] || git clone -q https://github.com/Jesuefe/zana-ride.git "$SRC"
cd "$SRC" || exit 1
git fetch -q origin main || { log "fetch failed"; exit 0; }
NEW=$(git rev-parse origin/main)
OLD=$(cat "$STATE/deployed" 2>/dev/null || echo "")
[ "$NEW" = "$OLD" ] && exit 0
git checkout -q -f -B main "$NEW"
if [ -n "$OLD" ] && git cat-file -e "$OLD" 2>/dev/null && git diff --quiet "$OLD" "$NEW" -- backend ops; then
  echo "$NEW" > "$STATE/deployed"; exit 0
fi
SUBJECT=$(git log -1 --format=%s)
[ "$(cat "$STATE/blocked" 2>/dev/null)" = "$NEW" ] || log "deploying $NEW: $SUBJECT"

# Host scripts ship with the code.
install -m 755 ops/zana-health.sh ops/zana-backup.sh ops/zana-autodeploy.sh ops/zana-smoke.sh ops/zana-env-guard.sh /usr/local/bin/
install -m 644 ops/zana.cron /etc/cron.d/zana

if [ -n "$OLD" ] && git cat-file -e "$OLD" 2>/dev/null && git diff --quiet "$OLD" "$NEW" -- backend; then
  echo "$NEW" > "$STATE/deployed"; log "ops-only change installed"; exit 0
fi

# A damaged docker-compose.yml on the server would restart the API without its
# payment, SMS and mail keys. Refuse, and try again on the next run so that
# repairing the file is enough. To remove a setting on purpose, create
# $STATE/allow-env-removal; it is used once.
if [ -e "$STATE/allow-env-removal" ]; then
  rm -f "$STATE/allow-env-removal"
elif ! LOST=$(/usr/local/bin/zana-env-guard.sh "$APP"); then
  if [ "$(cat "$STATE/blocked" 2>/dev/null)" != "$NEW" ]; then
    echo "$NEW" > "$STATE/blocked"
    log "blocked: compose file would drop settings: $LOST"
    mailto "[Zana deploy] blocked: server settings missing" "Commit $NEW ($SUBJECT) was NOT deployed. Production is unchanged.\n\n$APP/docker-compose.yml would drop these settings that the running API has:\n$LOST\n\nRestore them and the deploy will continue by itself."
  fi
  exit 0
fi
rm -f "$STATE/blocked"

cd backend
npm ci --no-audit --no-fund >/dev/null 2>&1 || npm install --no-audit --no-fund >/dev/null 2>&1
npx prisma generate >/dev/null 2>&1
if ! TSC=$(npx tsc --noEmit -p tsconfig.json 2>&1); then
  log "typecheck failed"; echo "$NEW" > "$STATE/deployed"
  mailto "[Zana deploy] blocked: typecheck failed" "Commit $NEW ($SUBJECT) was NOT deployed. Production is unchanged.\n\n$TSC"
  exit 0
fi

TS=$(date +%Y%m%d-%H%M%S)
tar czf "/root/zana-backups/api-src-$TS.tgz" -C "$APP" src prisma package.json package-lock.json
docker exec zana-api-package-postgres-1 pg_dump -U zana -Fc zana_db > "/root/zana-backups/db-$TS.dump"
rsync -a --delete "$SRC/backend/src/" "$APP/src/"
rsync -a "$SRC/backend/prisma/" "$APP/prisma/"
cp "$SRC/backend/package.json" "$SRC/backend/package-lock.json" "$APP/"
cd "$APP"
docker compose up -d --build api >> "$LOG" 2>&1

ok=0
for i in $(seq 1 60); do
  sleep 10
  if curl -fsS -m 5 -o /dev/null http://127.0.0.1:4000/api/v1/health; then ok=1; break; fi
done
if [ $ok = 1 ]; then
  echo "$NEW" > "$STATE/deployed"
  log "deployed $NEW"
  mailto "[Zana deploy] live: ${SUBJECT:0:80}" "Backend commit $NEW is live and healthy.\n\n$SUBJECT"
else
  log "health check failed, rolling back"
  rm -rf "$APP/src"; tar xzf "/root/zana-backups/api-src-$TS.tgz" -C "$APP"
  docker compose up -d --build api >> "$LOG" 2>&1
  echo "$NEW" > "$STATE/deployed"
  mailto "[Zana deploy] FAILED and rolled back" "Commit $NEW ($SUBJECT) did not become healthy within 10 minutes and was rolled back.\nDatabase backup: /root/zana-backups/db-$TS.dump\nLogs: docker logs zana-api-package-api-1"
fi
