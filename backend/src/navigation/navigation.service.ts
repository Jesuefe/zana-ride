import { BadGatewayException, BadRequestException, Injectable, Optional } from '@nestjs/common';
import { TrafficService } from './traffic.service';
import { PrismaService } from '../prisma/prisma.service';
import { assess } from '../road-reports/reports.logic';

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
export function decodePolyline6(str: string): [number, number][] {
  const out: [number, number][] = [];
  let i = 0, lat = 0, lng = 0;
  while (i < str.length) {
    for (const axis of [0, 1]) {
      let shift = 0, result = 0, b: number;
      do { b = str.charCodeAt(i++) - 63; result |= (b & 31) << shift; shift += 5; } while (b >= 32);
      const d = result & 1 ? ~(result >> 1) : result >> 1;
      if (axis === 0) lat += d; else lng += d;
    }
    out.push([lng / 1e6, lat / 1e6]);
  }
  return out;
}

// Valhalla maneuver type -> OSRM-style (type, modifier) so the app needs no change.
export function mapValhallaType(t: number): { type: string; modifier: string | null } {
  switch (t) {
    case 1: case 2: case 3: return { type: 'depart', modifier: null };
    case 4: return { type: 'arrive', modifier: null };
    case 5: return { type: 'arrive', modifier: 'right' };
    case 6: return { type: 'arrive', modifier: 'left' };
    case 9: case 18: case 20: case 23: return { type: 'turn', modifier: 'slight right' };
    case 10: return { type: 'turn', modifier: 'right' };
    case 11: return { type: 'turn', modifier: 'sharp right' };
    case 12: case 13: return { type: 'turn', modifier: 'uturn' };
    case 14: return { type: 'turn', modifier: 'sharp left' };
    case 15: return { type: 'turn', modifier: 'left' };
    case 16: case 19: case 21: case 24: return { type: 'turn', modifier: 'slight left' };
    case 25: return { type: 'merge', modifier: null };
    case 26: return { type: 'roundabout', modifier: 'right' };
    case 27: return { type: 'exit roundabout', modifier: null };
    default: return { type: 'continue', modifier: 'straight' };
  }
}

@Injectable()
export class NavigationService {
  /** Zana Maps: self-hosted Valhalla. When VALHALLA_URL is set it is tried first; OSRM is the fallback. */
  private valhalla = (process.env.VALHALLA_URL || '').replace(/\/$/, '');

  private base = (process.env.OSRM_BASE_URL || 'https://router.project-osrm.org').replace(/\/$/, '');

  constructor(@Optional() private traffic?: TrafficService, @Optional() private prisma?: PrismaService) {}

  /** Locations of confirmed road closures near this trip, so the router can avoid them. */
  private async closuresNear(from: { lat: number; lng: number }, to: { lat: number; lng: number }): Promise<{ lat: number; lon: number }[]> {
    if (!this.prisma) return [];
    try {
      const pad = 0.03;
      const rows = await this.prisma.roadReport.findMany({
        where: { kind: 'CLOSURE', status: 'ACTIVE', expiresAt: { gt: new Date() }, lat: { gte: Math.min(from.lat, to.lat) - pad, lte: Math.max(from.lat, to.lat) + pad }, lng: { gte: Math.min(from.lng, to.lng) - pad, lte: Math.max(from.lng, to.lng) + pad } },
        include: { votes: true }, take: 20,
      });
      return rows
        .filter((r) => assess(r.votes.filter((v) => v.vote === 'CONFIRM').length, r.votes.filter((v) => v.vote === 'GONE').length, r.votes.filter((v) => v.vote === 'WRONG').length).verification === 'CONFIRMED')
        .slice(0, 8).map((r) => ({ lat: r.lat, lon: r.lng }));
    } catch { return []; }
  }

  /** Route with the time adjusted for confirmed slow traffic (Zana drivers only). No data means no change. */
  async route(from: { lat: number; lng: number }, to: { lat: number; lng: number }): Promise<NavRoute & { baseDuration?: number; trafficDelay?: number }> {
    const r = await this.routeBase(from, to);
    const delay = Math.round(this.traffic?.delayFor(r.geometry, r.duration) ?? 0);
    return delay > 0 ? { ...r, duration: r.duration + delay, baseDuration: r.duration, trafficDelay: delay } : r;
  }

  private async routeBase(from: { lat: number; lng: number }, to: { lat: number; lng: number }): Promise<NavRoute> {
    for (const p of [from, to]) {
      if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng) || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180) {
        throw new BadRequestException('Invalid coordinates');
      }
    }
    if (this.valhalla) {
      try {
        return await this.viaValhalla(from, to);
      } catch {
        /* fall through to OSRM */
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

  private async viaValhalla(from: { lat: number; lng: number }, to: { lat: number; lng: number }): Promise<NavRoute> {
    const body: any = {
      locations: [{ lat: from.lat, lon: from.lng }, { lat: to.lat, lon: to.lng }],
      costing: 'motor_scooter',
      directions_options: { units: 'kilometers', language: 'en-US' },
    };
    const closures = await this.closuresNear(from, to);
    if (closures.length) body.exclude_locations = closures;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    try {
      const call = (b: any) => fetch(`${this.valhalla}/route`, { method: 'POST', signal: ctrl.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
      let res = await call(body);
      if (!res.ok && body.exclude_locations) {
        // avoiding the closure left no route (for example a closure at the destination): route normally rather than fail
        delete body.exclude_locations;
        res = await call(body);
      }
      if (!res.ok) throw new Error(`Valhalla ${res.status}`);
      const leg = ((await res.json()) as any)?.trip?.legs?.[0];
      if (!leg?.shape) throw new Error('No route');
      const geometry = decodePolyline6(leg.shape);
      const steps: NavStep[] = (leg.maneuvers ?? []).map((m: any) => {
        const { type, modifier } = mapValhallaType(m.type);
        const pt = geometry[m.begin_shape_index] ?? geometry[0];
        const name = (m.street_names?.[0] as string) ?? '';
        return {
          instruction: String(m.instruction ?? '').replace(/\.$/, ''),
          distance: Math.round((m.length ?? 0) * 1000),
          name, type, modifier, lat: pt[1], lng: pt[0],
        };
      });
      return {
        distance: Math.round((leg.summary?.length ?? 0) * 1000),
        duration: Math.round(leg.summary?.time ?? 0),
        geometry, steps,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
