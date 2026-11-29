import { BadRequestException, Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from './auth/roles.guard';
import { PrismaService } from './prisma/prisma.service';

type Ring = number[][];

// Ray-casting test on a GeoJSON ring ([lng, lat] pairs).
function inRing(lng: number, lat: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = Number(ring[i][0]), yi = Number(ring[i][1]);
    const xj = Number(ring[j][0]), yj = Number(ring[j][1]);
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// A polygon is its outer ring minus any holes.
function inPolygon(lng: number, lat: number, rings: Ring[]): boolean {
  if (!rings?.length || !inRing(lng, lat, rings[0])) return false;
  return !rings.slice(1).some((hole) => inRing(lng, lat, hole));
}

export function pointInBoundary(lng: number, lat: number, boundary: any): boolean {
  if (!boundary || !Array.isArray(boundary.coordinates)) return false;
  if (boundary.type === 'Polygon') return inPolygon(lng, lat, boundary.coordinates);
  if (boundary.type === 'MultiPolygon') return boundary.coordinates.some((poly: Ring[]) => inPolygon(lng, lat, poly));
  return false;
}

// Resolves a GPS point into the admin-managed service-zone hierarchy
// (MAIN zone → MINI zone). Used by the driver app to show the driver
// which area they are operating in.
@Controller('service-areas')
@UseGuards(JwtAuthGuard)
export class ServiceAreasController {
  constructor(private prisma: PrismaService) {}

  @Get('check')
  async check(@Query('lat') latRaw: string, @Query('lng') lngRaw: string) {
    const lat = Number(latRaw), lng = Number(lngRaw);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      throw new BadRequestException('VALID_LAT_LNG_REQUIRED');
    }
    const zones = await this.prisma.serviceZone.findMany({ where: { active: true } });
    const hits = zones.filter((z) => pointInBoundary(lng, lat, z.boundary));
    if (!hits.length) return { serviceable: false, zone: null };

    // Prefer the most specific zone the point falls in.
    const mini = hits.find((z) => z.zoneLevel === 'MINI');
    const zone = mini ?? hits[0];
    const parent = zone.parentZoneId ? zones.find((z) => z.id === zone.parentZoneId) : hits.find((z) => z.zoneLevel === 'MAIN' && z.id !== zone.id);
    return {
      serviceable: true,
      zone: {
        id: zone.id,
        name: zone.name,
        miniZone: zone.zoneLevel === 'MINI' ? zone.name : '—',
        city: zone.city,
        district: null,
        mainZone: zone.zoneLevel === 'MAIN' ? zone.name : parent?.name ?? null,
        parentZoneId: zone.parentZoneId ?? parent?.id ?? null,
        serviceTypes: zone.serviceTypes,
      },
    };
  }
}
