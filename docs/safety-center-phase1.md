# Safety Command Center, Phase 1

Branch: `feature/safety-center-command-redesign`. Not merged, not deployed.

## What changed
- `/dashboard/safety` rebuilt as sections: Overview, Live incidents, Incident history, Safety reports, Audit log, Emergency contacts. `/safety` still redirects here.
- New admin-only endpoints on the existing `SosController` (no schema change):
  - `GET /sos/overview` live counts; average time to acknowledge and % within target (target = `SOS_ACK_TARGET_SECONDS`, default 120), last 30 days.
  - `GET /sos/incidents` server-side pagination (max 100/page), filters: status, role, date range, search by incident ID, name, phone, trip ID. Replaces the old 250-record cap for history.
  - `GET /sos/audit` read-only list of SOS and report audit entries.
- Map: key now from `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` (no key in source for admin-web), one map per incident view, zero coordinates handled, missing coordinates show a message.
- Socket: one connection for the page lifetime; 15 s polling only as fallback (was 5 s polling plus a reconnect whenever the alert count changed).
- Resolve now needs a confirmation step.

## Deploy notes
- The admin build must have `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` set (Cloudflare Pages env), otherwise maps show a "key not configured" message.
- The Maps key that was in source is in git history and in other apps; rotate it and restrict it by HTTP referrer.

## Rollback
No migration. Revert the PR; old endpoints (`/sos/active`, `/sos/:id/*`) are untouched.

## Not yet built (later phases)
Assignment, escalation rules, investigations, response teams and safety roles, emergency contact management, analytics and CSV export, notification centre, evidence. These need new tables and are not started.
