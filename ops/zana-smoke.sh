#!/usr/bin/env bash
# Nightly end-to-end test (ride + PIN + share + call + delivery + business
# billing) against production with the QA accounts. Emails the result only
# when something fails, or when ZANA_SMOKE_REPORT=always.
set -uo pipefail
SRC=/root/zana-deploy-src
ALERT_TO="${ZANA_ALERT_TO:-$(cat /etc/zana/alert-to 2>/dev/null || echo admin@zanaride.rw)}"
OUT=$(docker exec -i "$(docker ps -q --filter label=com.docker.compose.project=zana-api-package --filter label=com.docker.compose.service=api | head -n1)" node - < "$SRC/ops/zana-smoke.js" 2>&1 | tail -1)
CODE=$?
mkdir -p /var/lib/zana-health
echo "$OUT" > /var/lib/zana-health/smoke.json
SUMMARY=$(echo "$OUT" | python3 -c '
import json,sys
try: d=json.loads(sys.stdin.read())
except Exception as e: print("Could not parse test output"); sys.exit()
if "fatal" in d: print("FATAL:", d["fatal"][:500])
for r in d.get("results",[]): print(("PASS " if r["pass"] else "FAIL ")+r["name"]+(" — "+str(r["detail"]) if r["detail"] else "")+" ("+str(r["ms"])+" ms)")
')
FAILS=$(echo "$SUMMARY" | grep -c "^FAIL\|^FATAL" || true)
# Receipts: the ride and delivery should each have produced an email.
sleep 20
RECEIPTS=$(grep -c "to=<customer@zanaride.rw>.*status=sent" <(journalctl -u postfix --since "-10 min" 2>/dev/null; tail -n 400 /var/log/mail.log 2>/dev/null) || true)
SUMMARY="$SUMMARY
Receipt emails delivered in the last 10 min: $RECEIPTS"
echo "$(date -Is) fails=$FAILS receipts=$RECEIPTS" >> /var/log/zana-smoke.log
if [ "$FAILS" != "0" ] || [ "${ZANA_SMOKE_REPORT:-}" = "always" ]; then
  printf "From: Zana Tests <noreply@zanaride.rw>\nTo: %s\nSubject: [Zana tests] %s\nAuto-Submitted: auto-generated\n\n%s\n" \
    "$ALERT_TO" "$([ "$FAILS" = "0" ] && echo "all passed" || echo "$FAILS failing")" "$SUMMARY" | /usr/sbin/sendmail -t -f noreply@zanaride.rw
fi
echo "$SUMMARY"
