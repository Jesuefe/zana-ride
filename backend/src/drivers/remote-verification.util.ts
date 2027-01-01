/**
 * Remote (virtual) vehicle verification: the photos a driver takes live with the camera instead of a
 * physical inspection. Shots map onto the existing "Vehicle photo - ..." document labels where one
 * exists, so older approval checks keep working; the new labels are extras.
 */
export type ShotGuide = 'car-front' | 'car-side' | 'car-rear' | 'car-inside' | 'car-dash' | 'plate' | 'bike-front' | 'bike-side' | 'bike-rear' | 'bike-dash' | 'helmets' | 'selfie';
export interface Shot { key: string; label: string; title: string; hint: string; guide: ShotGuide; driverLevel?: boolean }

export const SELFIE_LABEL = 'Live selfie';
export const SELFIE_SHOT: Shot = { key: 'selfie', label: SELFIE_LABEL, title: 'Live selfie', hint: 'Face the camera in good light. No sunglasses or cap.', guide: 'selfie', driverLevel: true };

const CAR: Shot[] = [
  { key: 'front', label: 'Vehicle photo - front', title: 'Front of the car', hint: 'Stand a few steps back so the whole front fits the frame.', guide: 'car-front' },
  { key: 'back', label: 'Vehicle photo - rear / plate', title: 'Back of the car', hint: 'Show the whole back, with the number plate visible.', guide: 'car-rear' },
  { key: 'left', label: 'Vehicle photo - left side', title: 'Left side', hint: 'Step back until the whole side fits.', guide: 'car-side' },
  { key: 'right', label: 'Vehicle photo - right side', title: 'Right side', hint: 'Step back until the whole side fits.', guide: 'car-side' },
  { key: 'inside-front', label: 'Vehicle photo - interior', title: 'Inside, front seats', hint: 'Show the front seats and seat belts.', guide: 'car-inside' },
  { key: 'inside-back', label: 'Vehicle photo - interior rear', title: 'Inside, back seats', hint: 'Show the back seats and seat belts.', guide: 'car-inside' },
  { key: 'dashboard', label: 'Vehicle photo - dashboard', title: 'Dashboard', hint: 'Show the dashboard and the odometer.', guide: 'car-dash' },
  { key: 'plate', label: 'Vehicle photo - plate close-up', title: 'Number plate', hint: 'Get close. The plate must be sharp and readable.', guide: 'plate' },
];

const MOTO: Shot[] = [
  { key: 'front', label: 'Vehicle photo - front', title: 'Front of the bike', hint: 'Show the headlight and front wheel.', guide: 'bike-front' },
  { key: 'back', label: 'Vehicle photo - rear / plate', title: 'Back of the bike', hint: 'Show the whole back, with the number plate visible.', guide: 'bike-rear' },
  { key: 'left', label: 'Vehicle photo - left side', title: 'Left side of the bike', hint: 'Step back until the whole bike fits.', guide: 'bike-side' },
  { key: 'right', label: 'Vehicle photo - right side', title: 'Right side of the bike', hint: 'Step back until the whole bike fits.', guide: 'bike-side' },
  { key: 'plate', label: 'Vehicle photo - plate close-up', title: 'Number plate', hint: 'Get close. The plate must be sharp and readable.', guide: 'plate' },
  { key: 'dashboard', label: 'Vehicle photo - dashboard', title: 'Dashboard', hint: 'Show the dashboard and the odometer.', guide: 'bike-dash' },
  { key: 'helmets', label: 'Vehicle photo - helmets', title: 'Both helmets', hint: 'Show your helmet and the passenger helmet side by side.', guide: 'helmets' },
];

const BICYCLE: Shot[] = [
  { key: 'front', label: 'Vehicle photo - front', title: 'Front of the bicycle', hint: 'Show the whole front.', guide: 'bike-front' },
  { key: 'left', label: 'Vehicle photo - left side', title: 'Left side', hint: 'Step back until the whole bicycle fits.', guide: 'bike-side' },
];

export function shotsFor(vehicleType?: string | null): Shot[] {
  const t = String(vehicleType ?? '').toUpperCase();
  if (t === 'MOTORCYCLE') return MOTO;
  if (t === 'BICYCLE') return BICYCLE;
  return CAR; // CAR, VAN, TRUCK and anything else use the car guide
}

export const CAMERA_SOURCES = ['CAMERA', 'CAMERA_FALLBACK'] as const;
export const MAX_CAPTURE_AGE_MS = 15 * 60_000;

export interface CaptureMeta {
  source: (typeof CAMERA_SOURCES)[number];
  takenAt: string;
  shot?: string;
  lat?: number | null;
  lng?: number | null;
  sharpness?: number | null;
  brightness?: number | null;
}

/** Checks the capture data sent with a live photo. Returns the cleaned data to store, or an error code. */
export function validateCapture(input: any, now = new Date()): { ok: true; meta: CaptureMeta } | { ok: false; error: string } {
  if (!input || typeof input !== 'object') return { ok: false, error: 'CAPTURE_REQUIRED' };
  if (!(CAMERA_SOURCES as readonly string[]).includes(input.source)) return { ok: false, error: 'CAMERA_ONLY' };
  const taken = Date.parse(String(input.takenAt ?? ''));
  if (Number.isNaN(taken)) return { ok: false, error: 'CAPTURE_TIME_INVALID' };
  if (taken > now.getTime() + 2 * 60_000) return { ok: false, error: 'CAPTURE_TIME_IN_FUTURE' };
  if (now.getTime() - taken > MAX_CAPTURE_AGE_MS) return { ok: false, error: 'CAPTURE_TOO_OLD' };
  const num = (v: any, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? Math.round(v * 1e6) / 1e6 : null);
  return {
    ok: true,
    meta: {
      source: input.source,
      takenAt: new Date(taken).toISOString(),
      shot: typeof input.shot === 'string' ? input.shot.slice(0, 40) : undefined,
      lat: num(input.lat, -90, 90),
      lng: num(input.lng, -180, 180),
      sharpness: num(input.sharpness, 0, 100000),
      brightness: num(input.brightness, 0, 255),
    },
  };
}
