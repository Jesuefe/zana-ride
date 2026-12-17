export const PLACE_CATEGORIES = ['RESTAURANT', 'SHOP', 'HOSPITAL', 'PHARMACY', 'FUEL', 'HOTEL', 'AIRPORT', 'SCHOOL', 'PUBLIC', 'PARKING', 'LANDMARK', 'PICKUP_POINT'] as const;
// Drivers may suggest only these; everything else is added by Zana staff.
export const DRIVER_SUGGEST = ['PICKUP_POINT', 'LANDMARK', 'PARKING', 'FUEL', 'PHARMACY'] as const;
export const MAX_SUGGESTIONS_PER_DAY = 5;
export const SUGGEST_DRIFT_M = 300;

export function cleanName(v: unknown): string {
  return String(v ?? '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
}
export function cleanNote(v: unknown): string | null {
  const t = String(v ?? '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 240);
  return t || null;
}
