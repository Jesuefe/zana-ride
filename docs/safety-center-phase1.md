# Safety Command Center

Branch `feature/safety-center-command-redesign`. Not merged, not deployed.

## What is built
- `/dashboard/safety` sections: Overview, Live incidents, Incident history, Investigations, Response teams, Safety reports, Analytics, Emergency contacts, Audit log, Safety settings. `/safety` still redirects here.
- Backend module `backend/src/safety` (`/safety/*`). Existing `/sos/*` endpoints and customer/driver SOS trigger are unchanged apart from two additions: the trigger now also notifies safety personnel, and legacy resolve stamps `resolvedAt`.
- Incidents: server-side pagination, filters (status, level, passenger/driver, officer, unassigned, date range), search by incident ID, name, phone, trip ID.
- Assignment and reassignment with history; manual escalation to level 2-4 with a required reason; automatic escalation sweep (every 30 s) for unacknowledged alerts using deadlines from Safety settings (defaults 120 s, 300 s, 900 s). Escalation never resolves or closes anything and never contacts outside services.
- Investigations with status flow, assignee, notes, findings, evidence links, documented outcome required to close, closed cases are locked.
- Safety reports: category, severity, officer, internal notes (never returned to customers), resolution reason.
- Emergency contacts (admin-managed); 112 shown as a verify-before-use baseline. Calls are never automatic.
- Notification centre (Socket.IO `safety:notification` plus stored rows, unread counts, links). Polling kept only as fallback.
- Analytics from real rows (date presets and custom range), CSV export (audited). Resolution time only covers incidents closed after `resolvedAt` was added.
- Audit log: read-only view of the existing `AuditLog` table with before/after values.
- Map: env-based key, one map per view, zero coordinates handled, missing coordinates handled. One socket for the page lifetime.

## Roles (enforced in the backend, `safety-access.ts`)
| Level | Source | Can |
|---|---|---|
| Safety Administrator | platform ADMIN account or `SAFETY_ADMIN` | everything |
| Safety Manager | `SAFETY_MANAGER` | incidents, assignment, escalation, investigations, reports, view team; not personnel or settings changes |
| Safety Officer | `SAFETY_OFFICER` | only incidents assigned to them: acknowledge, note, resolve; investigations assigned to them |
| Safety Auditor | `SAFETY_AUDITOR` | read-only: overview, history, reports, analytics, audit; phone numbers masked |
Personnel must already be Zana STAFF accounts. Non-ADMIN users without an active officer record get 403 on every `/safety/*` route.

## Database (additive only)
New tables: `SafetyOfficer`, `SosAssignment`, `SosEscalation`, `SafetyInvestigation`, `InvestigationEntry`, `EmergencyContact`, `SafetyConfig`, `SafetyNotification`.
New nullable/defaulted columns: `SosAlert.level` (default 1), `assignedToId`, `resolvedAt`; `TripReport.category`, `severity`, `assignedToId`, `internalNotes`, `resolutionReason`.
Tables use plain id columns (no foreign keys into `User`). The app uses `prisma db push` on start, so these apply automatically; nothing is dropped or rewritten.
Access protection: the API is the only reader (no Supabase/PostgREST exposure), so equivalent row protection is the backend permission matrix above. Audit rows are only ever inserted by the service; no endpoint edits or deletes them.

## Deploy checklist (when you approve)
1. Back up the database (`pg_dump`) before the schema deploy.
2. Set `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` for the admin build (Cloudflare Pages).
3. Rotate the old Maps key that is in git history and restrict the new one by referrer.
4. Add safety personnel in Response teams.

## Rollback
Revert the PR. New tables and columns are unused by old code and can stay; to remove them: `DROP TABLE` the eight tables and `ALTER TABLE "SosAlert" DROP COLUMN level, assignedToId, resolvedAt` / `"TripReport"` columns above.

## Tests
`backend/src/safety/safety.service.spec.ts`: permission matrix, officer scoping, auditor read-only, resolve rules, automatic escalation never closes an incident, config validation.
