export type SosAlert = {
  id: string;
  tripId?: string | null;
  lat?: number | null;
  lng?: number | null;
  status: 'ACTIVE' | 'ACKNOWLEDGED' | 'RESOLVED' | string;
  createdAt: string;
  acknowledgedAt?: string | null;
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
export type Overview = { active: number; acknowledged: number; resolved: number; total: number; openReports: number; windowDays: number; ackSample: number; avgAckSeconds: number | null; ackTargetSeconds: number; ackWithinTargetPct: number | null };
export type TripReport = { id: string; tripId: string; reason: string; details?: string | null; status: string; createdAt: string; reporter: { firstName: string | null; lastName: string | null; phone: string }; trip: { pickupAddress: string; destinationAddress: string; customer: { firstName: string | null; lastName: string | null; phone: string }; driver?: { user: { firstName: string | null; lastName: string | null; phone: string } } | null } };
export type AuditRow = { id: string; action: string; entityType: string; entityId?: string | null; beforeJson?: string | null; afterJson?: string | null; createdAt: string; actor?: { firstName: string | null; lastName: string | null; role: string } | null };

export const validCoord = (lat?: number | null, lng?: number | null) =>
  typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

export const alertCoord = (a: SosAlert): { lat: number; lng: number } | null => {
  if (validCoord(a.lat, a.lng)) return { lat: a.lat as number, lng: a.lng as number };
  if (validCoord(a.trip?.pickupLat, a.trip?.pickupLng)) return { lat: a.trip!.pickupLat, lng: a.trip!.pickupLng };
  return null;
};

export const fullName = (u?: { firstName: string | null; lastName: string | null } | null) => [u?.firstName, u?.lastName].filter(Boolean).join(' ') || 'Unknown';
export const shortId = (id: string) => 'SOS-' + id.slice(0, 8).toUpperCase();
export const fmtDuration = (sec: number | null) => sec == null ? '—' : sec < 60 ? `${sec}s` : sec < 3600 ? `${Math.floor(sec / 60)}m ${sec % 60}s` : `${Math.floor(sec / 3600)}h ${Math.floor((sec % 3600) / 60)}m`;
export const kigali = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Kigali', hour12: false });
