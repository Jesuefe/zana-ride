#!/usr/bin/env bash
# Pull-based static deploy for the Zana web apps (driver, customer, merchant, admin, landing).
# Every 2 minutes: if an app's folder changed on main, build it here and switch it live atomically.
# No Cloudflare build queue, no tokens. Pages are served by nginx from /var/www/zana-web/<app>/current.
# Usage: zana-web-deploy.sh [app ...]   (no args = every app that changed)
set -uo pipefail
exec 9>/var/lock/zana-web-deploy.lock
flock -n 9 || exit 0

SRC=/root/zana-web-src
OUT=/var/www/zana-web
STATE=/var/lib/zana-web-deploy
LOG=/var/log/zana-web-deploy.log
declare -A DIR=([driver]=driver-web [customer]=customer-web [merchant]=merchant-web [admin]=admin-web [landing]=landing)
mkdir -p "$STATE" "$OUT"
log() { echo "$(date -Is) $*" >> "$LOG"; }

[ -d "$SRC/.git" ] || git clone -q https://github.com/Jesuefe/zana-ride.git "$SRC"
cd "$SRC" || exit 1
BRANCH=${ZANA_WEB_BRANCH:-main}
git fetch -q origin "$BRANCH" || { log "fetch failed"; exit 0; }
NEW=$(git rev-parse "origin/$BRANCH")
git checkout -q -f -B "$BRANCH" "$NEW"

APPS=("$@"); [ ${#APPS[@]} -eq 0 ] && APPS=(driver customer merchant admin landing)
for app in "${APPS[@]}"; do
  d=${DIR[$app]:-}; [ -n "$d" ] || { log "unknown app $app"; continue; }
  OLD=$(cat "$STATE/$app" 2>/dev/null || echo "")
  if [ $# -eq 0 ] && [ -n "$OLD" ] && git cat-file -e "$OLD" 2>/dev/null && git diff --quiet "$OLD" "$NEW" -- "$d"; then
    echo "$NEW" > "$STATE/$app"; continue
  fi
  # An app that has never been served from here is not built unless asked for by name.
  [ $# -eq 0 ] && [ ! -e "$OUT/$app/current" ] && continue
  log "building $app @ ${NEW:0:8}"
  rm -rf "/tmp/zana-web-build-$app" && cp -r "$SRC/$d" "/tmp/zana-web-build-$app" || continue
  ( cd "/tmp/zana-web-build-$app" &&
    nice -n 10 npm ci --no-audit --no-fund >/dev/null 2>&1 && nice -n 10 npx next build >> "$LOG" 2>&1 ) \
    && [ -f "/tmp/zana-web-build-$app/out/index.html" ] || { log "build FAILED for $app (live site unchanged)"; rm -rf "/tmp/zana-web-build-$app"; continue; }
  REL="$OUT/$app/releases/${NEW:0:8}-$(date +%H%M%S)"
  mkdir -p "$REL" && cp -r "/tmp/zana-web-build-$app/out/." "$REL/"
  ln -sfn "$REL" "$OUT/$app/current.new" && mv -Tf "$OUT/$app/current.new" "$OUT/$app/current"
  ls -1dt "$OUT/$app/releases"/* | tail -n +4 | xargs -r rm -rf      # keep the last 3 releases for rollback
  rm -rf "/tmp/zana-web-build-$app"
  echo "$NEW" > "$STATE/$app"
  log "LIVE $app @ ${NEW:0:8}"
done
