import { BadGatewayException, BadRequestException, Injectable } from '@nestjs/common';

export type NavStep = { instruction: string; distance: number; name: string; type: string; modifier: string | null; lat: number; lng: number };
export type NavRoute = { distance: number; duration: number; geometry: [number, number][]; steps: NavStep[] };

const MODIFIER: Record<string, string> = {
  'uturn': 'Make a U-turn',
  'sharp right': 'Turn sharp right',
  'right': 'Turn right',
  'slight right': 'Bear right',
  'straight': 'Continue straight',
  'slight left': 'Bear left',
  'left': 'Turn left',
  'sharp left': 'Turn sharp left',
};

export function instructionFor(type: string, modifier: string | null, name: string, exit?: number): string {
  const on = name ? ` onto ${name}` : '';
  const dir = modifier ? MODIFIER[modifier] ?? 'Continue' : 'Continue';
  switch (type) {
    case 'depart': return name ? `Head out on ${name}` : 'Start driving';
    case 'arrive': return modifier === 'left' ? 'Arrive, destination on your left' : modifier === 'right' ? 'Arrive, destination on your right' : 'You have arrived';
    case 'roundabout':
    case 'rotary': return exit ? `At the roundabout, take exit ${exit}${on}` : `Enter the roundabout${on}`;
    case 'exit roundabout':
    case 'exit rotary': return `Exit the roundabout${on}`;
    case 'merge': return `Merge${on}`;
    case 'fork': return `${modifier?.includes('left') ? 'Keep left' : modifier?.includes('right') ? 'Keep right' : 'Continue'} at the fork${on}`;
    case 'end of road': return `${dir} at the end of the road${on}`;
    case 'continue': return modifier && modifier !== 'straight' ? `${dir}${on}` : `Continue${name ? ` on ${name}` : ''}`;
    case 'new name': return `Continue${on}`;
    default: return `${dir}${on}`;
  }
}

/**
 * Turn-by-turn route for the driver app, from OSRM (free, OpenStreetMap data).
 * Point OSRM_BASE_URL at a self-hosted OSRM for production volume; the public
 * demo server is fine for testing but has no uptime or rate guarantees.
 */
@Injectable()
export class NavigationService {
  private base = (process.env.OSRM_BASE_URL || 'https://router.project-osrm.org').replace(/\/$/, '');

  async route(from: { lat: number; lng: number }, to: { lat: number; lng: number }): Promise<NavRoute> {
    for (const p of [from, to]) {
      if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng) || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180) {
        throw new BadRequestException('Invalid coordinates');
      }
    }
    const url = `${this.base}/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson&steps=true`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`Routing service returned ${res.status}`);
      const data = (await res.json()) as any;
      const r = data?.routes?.[0];
      if (!r?.geometry?.coordinates?.length) throw new Error('No drivable route found');
      const steps: NavStep[] = (r.legs?.[0]?.steps ?? []).map((s: any) => ({
        instruction: instructionFor(s.maneuver?.type, s.maneuver?.modifier ?? null, s.name ?? '', s.maneuver?.exit),
        distance: Math.round(s.distance ?? 0),
        name: s.name ?? '',
        type: s.maneuver?.type ?? '',
        modifier: s.maneuver?.modifier ?? null,
        lat: s.maneuver?.location?.[1],
        lng: s.maneuver?.location?.[0],
      }));
      return { distance: Math.round(r.distance), duration: Math.round(r.duration), geometry: r.geometry.coordinates, steps };
    } catch (e: any) {
      throw new BadGatewayException(`Navigation is not available right now (${e?.message ?? 'routing error'})`);
    } finally {
      clearTimeout(timer);
    }
  }
}
