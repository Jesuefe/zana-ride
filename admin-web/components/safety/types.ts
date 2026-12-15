export type SosAlert = {
  id: string;
  tripId?: string | null;
  lat?: number | null;
  lng?: number | null;
  status: 'ACTIVE' | 'ACKNOWLEDGED' | 'RESOLVED' | string;
  createdAt: string;
  acknowledgedAt?: string | null;
  level?: number;
  assignedToId?: string | null;
  assignee?: { id: string; firstName?: string | null; lastName?: string | null } | null;
  customer: { firstName: string | null; lastName: string | null; phone: string };
  role?: 'CUSTOMER' | 'DRIVER' | 'ADMIN' | 'MERCHANT';
  trip?: {
    pickupAddress: string;
    destinationAddress: string;
    pickupLat: number;
    pickupLng: number;
    driver?: {
      vehicle: string;
      plate: string;
      lastLat?: number | null;
      lastLng?: number | null;
      user: { firstName: string | null; lastName: string | null; phone: string };
    } | null;
  } | null;
};

export type SosEvent = { id: string; action: string; actor?: { firstName: string | null; lastName: string | null; role: string } | null; beforeJson?: string | null; afterJson?: string | null; createdAt: string };
export type Page<T> = { items: T[]; total: number; page: number; pageSize: number; pages: number };
export type Overview = { escalated: number; unassigned: number; officersActive: number; active: number; acknowledged: number; resolved: number; total: number; openReports: number; windowDays: number; ackSample: number; avgAckSeconds: number | null; ackTargetSeconds: number; ackWithinTargetPct: number | null };
export type TripReport = { severity?: string | null; category?: string | null; internalNotes?: string | null; resolutionReason?: string | null; assignee?: Person;  id: string; tripId: string; reason: string; details?: string | null; status: string; createdAt: string; reporter: { firstName: string | null; lastName: string | null; phone: string }; trip: { pickupAddress: string; destinationAddress: string; customer: { firstName: string | null; lastName: string | null; phone: string }; driver?: { user: { firstName: string | null; lastName: string | null; phone: string } } | null } };
export type AuditRow = { id: string; action: string; entityType: string; entityId?: string | null; beforeJson?: string | null; afterJson?: string | null; createdAt: string; actor?: { firstName: string | null; lastName: string | null; role: string } | null };

export const validCoord = (lat?: number | null, lng?: number | null) =>
  typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

export const alertCoord = (a: SosAlert): { lat: number; lng: number } | null => {
  if (validCoord(a.lat, a.lng)) return { lat: a.lat as number, lng: a.lng as number };
  if (validCoord(a.trip?.pickupLat, a.trip?.pickupLng)) return { lat: a.trip!.pickupLat, lng: a.trip!.pickupLng };
  return null;
};

export const fullName = (u?: { firstName?: string | null; lastName?: string | null } | null) => [u?.firstName, u?.lastName].filter(Boolean).join(' ') || 'Unknown';
export const shortId = (id: string) => 'SOS-' + id.slice(0, 8).toUpperCase();
export const fmtDuration = (sec: number | null) => sec == null ? '—' : sec < 60 ? `${sec}s` : sec < 3600 ? `${Math.floor(sec / 60)}m ${sec % 60}s` : `${Math.floor(sec / 3600)}h ${Math.floor((sec % 3600) / 60)}m`;
export const kigali = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Kigali', hour12: false });

export type Level = 'ADMIN' | 'MANAGER' | 'OFFICER' | 'AUDITOR';
export type Person = { id?: string; firstName?: string | null; lastName?: string | null; role?: string } | null;
export type Detail = SosAlert & {
  events: (SosEvent & { actor: Person })[];
  assignments: { id: string; createdAt: string; note?: string | null; officer: Person; by: Person }[];
  escalations: { id: string; level: number; reason: string; automatic: boolean; createdAt: string; by: Person }[];
};
export type Officer = { id: string; userId: string; role: string; active: boolean; available: boolean; firstName: string | null; lastName: string | null; phone?: string | null; openIncidents: number };
export type Investigation = { id: string; sosId?: string | null; reportId?: string | null; title: string; status: string; assignee?: Person; involved?: string | null; outcome?: string | null; createdAt: string; updatedAt: string; closedAt?: string | null; entries?: { id: string; kind: string; body: string; url?: string | null; createdAt: string; author: Person }[] };
export type Contact = { id: string; name: string; phone: string; email?: string | null; type: string; availability?: string | null; region: string; active: boolean };
export type Notice = { id: string; category: string; title: string; body?: string | null; link?: string | null; readAt?: string | null; createdAt: string };
export const LEVEL_LABEL: Record<number, string> = { 1: 'L1 Standard', 2: 'L2 High', 3: 'L3 Critical', 4: 'L4 Management' };
