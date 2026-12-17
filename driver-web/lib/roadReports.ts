import { api } from './api/client';

export type RoadReport = {
  id: string; kind: string; group: string; lat: number; lng: number; createdAt: string; expiresAt: string;
  confirms: number; gone: number; wrong: number; verification: 'UNVERIFIED' | 'CONFIRMED'; confidence: number; mine: boolean; myVote: string | null;
};

export const REPORT_GROUPS: { key: string; title: string; kinds: { kind: string; icon: string }[] }[] = [
  { key: 'TRAFFIC', title: 'Traffic ', kinds: [{ kind: 'JAM', icon: '🚗' }, { kind: 'SLOW', icon: '🐢' }, { kind: 'HEAVY', icon: '🚦' }, { kind: 'CLEARED', icon: '✅' }] },
  { key: 'INCIDENT', title: 'Incidents', kinds: [{ kind: 'ACCIDENT', icon: '💥' }, { kind: 'BREAKDOWN', icon: '🔧' }, { kind: 'OBSTRUCTION', icon: '🚧' }, { kind: 'FLOODING', icon: '🌊' }, { kind: 'FALLEN_OBJECTS', icon: '📦' }] },
  { key: 'CONDITION', title: 'Road condition', kinds: [{ kind: 'POTHOLE', icon: '🕳️' }, { kind: 'DAMAGED_SURFACE', icon: '🛣️' }, { kind: 'DANGEROUS_SECTION', icon: '⚠️' }, { kind: 'POOR_VISIBILITY', icon: '🌫️' }] },
  { key: 'ACCESS', title: 'Road access', kinds: [{ kind: 'CLOSURE', icon: '⛔' }, { kind: 'DIVERSION', icon: '↪️' }, { kind: 'CONSTRUCTION', icon: '👷' }, { kind: 'RESTRICTED_ACCESS', icon: '🚫' }] },
];
export const ICON: Record<string, string> = Object.fromEntries(REPORT_GROUPS.flatMap((g) => g.kinds.map((k) => [k.kind, k.icon])));

export const fetchReports = (lat: number, lng: number) => api.get<RoadReport[]>(`/driver/reports?lat=${lat.toFixed(4)}&lng=${lng.toFixed(4)}&radiusKm=4`);
export const sendReport = (kind: string, lat: number, lng: number) => api.post<any>('/driver/reports', { kind, lat, lng });
export const voteReport = (id: string, vote: 'CONFIRM' | 'GONE' | 'WRONG') => api.post<any>(`/driver/reports/${id}/vote`, { vote });

export const PLACE_KINDS: { kind: string; icon: string }[] = [
  { kind: 'PICKUP_POINT', icon: '📍' }, { kind: 'LANDMARK', icon: '🏛️' }, { kind: 'PARKING', icon: '🅿️' }, { kind: 'FUEL', icon: '⛽' }, { kind: 'PHARMACY', icon: '💊' },
];
export const suggestPlace = (name: string, category: string, lat: number, lng: number) => api.post<any>('/driver/places', { name, category, lat, lng });
