#!/usr/bin/env bash
# Zana production health check. Runs every 5 minutes from /etc/cron.d/zana.
# Emails ops when a check starts failing, every 2 hours while it keeps
# failing, and once when it recovers. Lives on the host (not in the API)
# so it still works when the API itself is down.
# Recipients: ZANA_ALERT_TO, else /etc/zana/alert-to, else admin@zanaride.rw.
set -uo pipefail

ALERT_TO="${ZANA_ALERT_TO:-$(cat /etc/zana/alert-to 2>/dev/null || echo admin@zanaride.rw)}"
STATE_DIR=/var/lib/zana-health
mkdir -p "$STATE_DIR"
API_URL="https://zana.ajumalink.com/api/v1/health"
REPEAT_SECONDS=7200
now=$(date +%s)
failures=()

send() {
  printf "From: Zana Monitor <noreply@zanaride.rw>\nTo: %s\nSubject: %s\nAuto-Submitted: auto-generated\nContent-Type: text/plain; charset=utf-8\n\n%b\n" \
    "$ALERT_TO" "$1" "$2" | /usr/sbin/sendmail -t -f noreply@zanaride.rw || logger -t zana-health "could not send alert: $1"
}

rec() { # name status detail
  local f="$STATE_DIR/$1.state" prev="ok" last=0
  [ -f "$f" ] && read -r prev last < "$f"
  if [ "$2" = fail ]; then
    failures+=("$1: $3")
    if [ "$prev" != fail ] || [ $((now - last)) -ge $REPEAT_SECONDS ]; then
      send "[Zana ALERT] $1" "Check failed: $1\n\n$3\n\nHost: $(hostname)  Time: $(TZ=Africa/Kigali date)"
      echo "fail $now" > "$f"
    fi
  else
    [ "$prev" = fail ] && send "[Zana OK] $1 recovered" "$1 is healthy again.\n\nTime: $(TZ=Africa/Kigali date)"
    echo "ok $now" > "$f"
  fi
}

check() { # name fn
  local out
  if out=$("$2" 2>&1); then rec "$1" ok ""; else rec "$1" fail "$out"; fi
}

api_up() { curl -fsS -m 10 -o /dev/null "$API_URL" || { echo "GET $API_URL failed"; return 1; }; }
containers_up() {
  local bad=""
  # By compose label: a container keeps its service label even if a recreate
  # leaves it running under a prefixed name.
  for s in api postgres redis cloudflared; do
    [ -n "$(docker ps -q --filter label=com.docker.compose.project=zana-api-package --filter label=com.docker.compose.service="$s")" ] || bad="$bad $s"
  done
  [ -z "$bad" ] || { echo "Not running:$bad"; return 1; }
}
mail_queue() {
  local n; n=$(mailq 2>/dev/null | grep -c '^[A-F0-9]\{8,\}' || true)
  [ "${n:-0}" -lt 30 ] || { echo "$n messages stuck in the mail queue (receipts and codes may be delayed). Run: mailq"; return 1; }
}
disk() {
  local p; p=$(df --output=pcent / | tail -1 | tr -dc 0-9)
  [ "$p" -lt 88 ] || { echo "Root disk ${p}% full"; return 1; }
}
waiting_rides() {
  local n; n=$(docker exec zana-api-package-postgres-1 psql -U zana -d zana_db -tAc \
    "select count(*) from \"Trip\" where status='SEARCHING_DRIVER' and \"requestedAt\" < now() - interval '6 minutes' and \"requestedAt\" > now() - interval '60 minutes'" 2>/dev/null | tr -dc 0-9)
  [ "${n:-0}" -lt 3 ] || { echo "$n customers have waited over 6 minutes for a driver. Check driver supply and surge."; return 1; }
}
backup_fresh() {
  local f; f=$(ls -1t /root/zana-backups/nightly/*db.dump.gpg 2>/dev/null | head -1)
  [ -n "$f" ] || { echo "No nightly backup found"; return 1; }
  [ $((now - $(stat -c %Y "$f"))) -lt 93600 ] || { echo "Last nightly backup is older than 26 hours: $f"; return 1; }
}
offsite_backup() {
  [ -f /var/lib/zana-backup/offsite.ok ] && [ $((now - $(stat -c %Y /var/lib/zana-backup/offsite.ok))) -lt 93600 ] && return 0
  echo "Off-server backup copy is not configured or has not succeeded in 26 hours. Backups exist only on this VPS."
  return 1
}

check api api_up
check containers containers_up
check mail-queue mail_queue
check disk disk
check waiting-rides waiting_rides
check backup backup_fresh
check offsite-backup offsite_backup

# Status file the admin dashboard reads.
python3 - "$STATE_DIR/status.json" "${failures[@]}" <<'PY'
import json, sys, datetime, os
path, fails = sys.argv[1], sys.argv[2:]
tmp = path + '.tmp'
json.dump({"checkedAt": datetime.datetime.utcnow().isoformat() + "Z", "ok": not fails, "failures": fails}, open(tmp, 'w'))
os.replace(tmp, path)
PY
