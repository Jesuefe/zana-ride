import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { DriverApprovalStatus, DriverOnlineStatus, ServiceType, TripStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { pointInBoundary } from '../service-areas.controller';

export type SurgeQuote = {
  multiplier: number;
  reason: string | null;
  label: string | null;
  zoneId: string | null;
  zoneName: string | null;
  /** Minutes until the boost is expected to end, when it follows a schedule or a set end time (null for live demand). */
  endsInMinutes?: number | null;
};

type CachedZone = { id: string; name: string; city: string; level: string; parentZoneId: string | null; boundary: any };
type Rule = {
  id: string; name: string; reason: string; city: string | null; zoneId: string | null;
  serviceTypes: string[]; multiplier: number; daysOfWeek: number[];
  startMinute: number | null; endMinute: number | null; lastWeekOfMonthOnly: boolean;
  startsAt: Date | null; endsAt: Date | null; active: boolean;
};
type Settings = { enabled: boolean; demandEnabled: boolean; maxMultiplier: number; bikeMaxMultiplier: number; weatherAutoRain: boolean; rainMultiplier: number };
export type ZoneWeather = { zoneId: string; zoneName: string; raining: boolean; precipitationMm: number; weatherCode: number; temperatureC: number | null; description: string; checkedAt: string };

// WMO weather codes (Open-Meteo).
const WMO: Record<number, string> = { 0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Fog', 51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle', 61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain', 80: 'Rain showers', 81: 'Heavy showers', 82: 'Violent showers', 95: 'Thunderstorm', 96: 'Thunderstorm with hail', 99: 'Thunderstorm with hail' };
const RAIN_CODES = new Set([61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99]);
// Keep the rain surge on this long after the last wet reading; Kigali
// roads stay slick and riders stay sheltered for a while after a shower.
const RAIN_TAIL_MS = 40 * 60_000;

// Kigali-tuned demand ladder. Small steps on purpose: passengers in Rwanda
// are very price sensitive and RURA watches fare spikes, so live demand
// never adds more than +30% on its own.
const DEMAND_LEVELS = [1, 1.05, 1.1, 1.2, 1.3];

const REASON_LABELS: Record<string, string> = {
  RUSH_HOUR: 'Rush hour',
  NIGHT: 'Late night',
  RAIN: 'Rain',
  EVENT: 'Event nearby',
  UMUGANDA: 'After Umuganda',
  HOLIDAY: 'Public holiday',
  DEMAND: 'High demand',
  MANUAL: 'Busy period',
};

// Rwanda defaults, seeded once. Rain and events are switched on by ops from
// the admin Surge page (one tap, time-boxed), because they can't be predicted.
const DEFAULT_RULES: Array<Omit<Rule, 'id' | 'active' | 'startsAt' | 'endsAt' | 'zoneId'>> = [
  { name: 'Kigali morning rush', reason: 'RUSH_HOUR', city: 'Kigali', serviceTypes: ['ALL'], multiplier: 1.1, daysOfWeek: [1, 2, 3, 4, 5], startMinute: 390, endMinute: 540, lastWeekOfMonthOnly: false },
  { name: 'Kigali evening rush', reason: 'RUSH_HOUR', city: 'Kigali', serviceTypes: ['ALL'], multiplier: 1.15, daysOfWeek: [1, 2, 3, 4, 5], startMinute: 1020, endMinute: 1170, lastWeekOfMonthOnly: false },
  { name: 'Late night (fewer riders on the road)', reason: 'NIGHT', city: null, serviceTypes: ['ALL'], multiplier: 1.1, daysOfWeek: [], startMinute: 1320, endMinute: 300, lastWeekOfMonthOnly: false },
  { name: 'Friday & Saturday night out', reason: 'NIGHT', city: 'Kigali', serviceTypes: ['ALL'], multiplier: 1.2, daysOfWeek: [5, 6], startMinute: 1260, endMinute: 180, lastWeekOfMonthOnly: false },
  { name: 'After Umuganda (last Saturday)', reason: 'UMUGANDA', city: null, serviceTypes: ['ALL'], multiplier: 1.1, daysOfWeek: [6], startMinute: 660, endMinute: 840, lastWeekOfMonthOnly: true },
];

// Previous (steeper) seeded values. Rows still holding exactly these were
// never touched by ops, so they are softened on boot; edited rows are kept.
const PREVIOUS_RULE_MULTIPLIERS: Record<string, number> = {
  'Kigali morning rush': 1.2,
  'Kigali evening rush': 1.25,
  'Late night (fewer riders on the road)': 1.15,
  'Friday & Saturday night out': 1.3,
  'After Umuganda (last Saturday)': 1.2,
};
const PREVIOUS_SETTINGS = { maxMultiplier: 1.8, bikeMaxMultiplier: 1.5, rainMultiplier: 1.3 };
const SOFT_SETTINGS = { maxMultiplier: 1.5, bikeMaxMultiplier: 1.3, rainMultiplier: 1.15 };

@Injectable()
export class SurgeService implements OnModuleInit {
  private readonly logger = new Logger(SurgeService.name);
  private zones: CachedZone[] = [];
  private rules: Rule[] = [];
  private settings: Settings = { enabled: true, demandEnabled: true, weatherAutoRain: true, ...SOFT_SETTINGS };
  private weather = new Map<string, ZoneWeather>();
  private weatherError: string | null = null;
  // `${mainZoneId}:${serviceType}` → index into DEMAND_LEVELS
  private demandLevel = new Map<string, number>();
  private demandStats = new Map<string, { searching: number; drivers: number }>();

  constructor(private prisma: PrismaService) {}

  async onModuleInit() {
    try {
      await this.seedDefaults();
      await this.reload();
      setTimeout(() => void this.pollWeather(), 15_000);
    } catch (e: any) {
      this.logger.error(`Surge init failed, surge disabled until next reload: ${e?.message}`);
      this.settings.enabled = false;
    }
  }

  private async seedDefaults() {
    const existing = await this.prisma.surgeSettings.findUnique({ where: { id: 'default' } });
    if (existing) {
      await this.softenUntouchedDefaults(existing);
      return;
    }
    await this.prisma.surgeSettings.create({ data: { id: 'default', ...SOFT_SETTINGS } });
    if ((await this.prisma.surgeRule.count()) === 0) {
      await this.prisma.surgeRule.createMany({ data: DEFAULT_RULES.map((r) => ({ ...r, createdBy: 'system' })) });
    }
  }

  private async softenUntouchedDefaults(existing: { maxMultiplier: number; bikeMaxMultiplier: number; rainMultiplier: number }) {
    const data: Record<string, number> = {};
    for (const key of Object.keys(PREVIOUS_SETTINGS) as Array<keyof typeof PREVIOUS_SETTINGS>) {
      if (existing[key] === PREVIOUS_SETTINGS[key]) data[key] = SOFT_SETTINGS[key];
    }
    if (Object.keys(data).length) {
      await this.prisma.surgeSettings.update({ where: { id: 'default' }, data });
      await this.audit('system', 'SURGE_SETTINGS_SOFTENED', 'default', data);
    }
    for (const rule of DEFAULT_RULES) {
      const prev = PREVIOUS_RULE_MULTIPLIERS[rule.name];
      if (prev === undefined) continue;
      await this.prisma.surgeRule.updateMany({
        where: { createdBy: 'system', name: rule.name, multiplier: prev },
        data: { multiplier: rule.multiplier },
      });
    }
  }

  @Interval(60_000)
  async reload() {
    const [zones, rules, settings] = await Promise.all([
      this.prisma.serviceZone.findMany({ where: { active: true }, select: { id: true, name: true, city: true, zoneLevel: true, parentZoneId: true, boundary: true } }),
      this.prisma.surgeRule.findMany({ where: { active: true } }),
      this.prisma.surgeSettings.findUnique({ where: { id: 'default' } }),
    ]);
    this.zones = zones.map((z) => ({ id: z.id, name: z.name, city: z.city, level: z.zoneLevel, parentZoneId: z.parentZoneId, boundary: z.boundary }));
    this.rules = rules as Rule[];
    if (settings) this.settings = { enabled: settings.enabled, demandEnabled: settings.demandEnabled, maxMultiplier: settings.maxMultiplier, bikeMaxMultiplier: settings.bikeMaxMultiplier, weatherAutoRain: settings.weatherAutoRain, rainMultiplier: settings.rainMultiplier };
    await this.recomputeDemand().catch((e) => this.logger.warn(`Demand pass failed: ${e?.message}`));
  }

  // Live weather per MAIN zone from Open-Meteo (free, no key, ~1-2 km
  // model grid). Every 10 minutes. When a zone is wet, a time-boxed RAIN
  // rule is created or extended for that zone; once it's dry the rule
  // simply runs out RAIN_TAIL_MS later. Ops can switch this off.
  @Interval(600_000)
  async pollWeather() {
    const mains = this.zones.filter((z) => z.level === 'MAIN');
    if (!mains.length) return;
    const points = mains.map((z) => ({ zone: z, c: this.centroid(z.boundary) })).filter((p) => p.c) as { zone: CachedZone; c: { lat: number; lng: number } }[];
    if (!points.length) return;
    try {
      const url = 'https://api.open-meteo.com/v1/forecast?timezone=Africa%2FKigali&current=precipitation,rain,showers,weather_code,temperature_2m'
        + `&latitude=${points.map((p) => p.c.lat.toFixed(4)).join(',')}&longitude=${points.map((p) => p.c.lng.toFixed(4)).join(',')}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      const res = await fetch(url, { signal: controller.signal }).finally(() => clearTimeout(timer));
      if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
      const body: any = await res.json();
      const list: any[] = Array.isArray(body) ? body : [body];
      const now = new Date();
      for (let i = 0; i < points.length; i++) {
        const cur = list[i]?.current;
        if (!cur) continue;
        const precipitation = Number(cur.precipitation ?? 0) || 0;
        const code = Number(cur.weather_code ?? 0) || 0;
        const raining = precipitation >= 0.3 || RAIN_CODES.has(code);
        const zone = points[i].zone;
        this.weather.set(zone.id, {
          zoneId: zone.id, zoneName: zone.name, raining, precipitationMm: precipitation, weatherCode: code,
          temperatureC: cur.temperature_2m ?? null, description: WMO[code] ?? 'Unknown', checkedAt: now.toISOString(),
        });
        if (raining && this.settings.enabled && this.settings.weatherAutoRain) await this.extendAutoRain(zone, now);
      }
      this.weatherError = null;
      await this.reload();
    } catch (e: any) {
      this.weatherError = e?.message ?? 'Weather check failed';
      this.logger.warn(`Weather poll failed: ${this.weatherError}`);
    }
  }

  private async extendAutoRain(zone: CachedZone, now: Date) {
    const endsAt = new Date(now.getTime() + RAIN_TAIL_MS);
    const existing = await this.prisma.surgeRule.findFirst({
      where: { createdBy: 'weather', zoneId: zone.id, active: true, endsAt: { gt: now } },
      orderBy: { endsAt: 'desc' },
    });
    if (existing) {
      await this.prisma.surgeRule.update({ where: { id: existing.id }, data: { endsAt, multiplier: this.settings.rainMultiplier } });
      return;
    }
    const rule = await this.prisma.surgeRule.create({
      data: { name: `Rain (auto): ${zone.name}`, reason: 'RAIN', zoneId: zone.id, multiplier: this.settings.rainMultiplier, serviceTypes: ['ALL'], startsAt: now, endsAt, createdBy: 'weather' },
    });
    await this.audit('weather', 'SURGE_AUTO_RAIN_STARTED', rule.id, { zone: zone.name });
    this.logger.log(`Rain detected in ${zone.name}: auto surge ×${this.settings.rainMultiplier} on`);
  }

  /** Resolve a point into its MINI zone (if any) and MAIN zone. */
  locate(lat: number, lng: number): { mini: CachedZone | null; main: CachedZone | null } {
    const hits = this.zones.filter((z) => pointInBoundary(lng, lat, z.boundary));
    const mini = hits.find((z) => z.level === 'MINI') ?? null;
    const main = (mini?.parentZoneId ? this.zones.find((z) => z.id === mini.parentZoneId) : null)
      ?? hits.find((z) => z.level === 'MAIN') ?? null;
    return { mini, main };
  }

  // Live demand: open requests vs. online drivers per MAIN zone and vehicle
  // type. Moves at most one level per minute in either direction so prices
  // don't flicker while a passenger is choosing.
  private async recomputeDemand() {
    if (!this.settings.demandEnabled) { this.demandLevel.clear(); this.demandStats.clear(); return; }
    const since = new Date(Date.now() - 15 * 60_000);
    const [searching, drivers] = await Promise.all([
      this.prisma.trip.findMany({ where: { status: TripStatus.SEARCHING_DRIVER, requestedAt: { gte: since } }, select: { pickupLat: true, pickupLng: true, serviceType: true } }),
      this.prisma.driver.findMany({
        where: { approvalStatus: DriverApprovalStatus.APPROVED, onlineStatus: DriverOnlineStatus.ONLINE, lastLat: { not: null }, lastLng: { not: null } },
        select: { lastLat: true, lastLng: true, serviceType: true },
      }),
    ]);
    const stats = new Map<string, { searching: number; drivers: number }>();
    const bump = (lat: number, lng: number, type: string, field: 'searching' | 'drivers') => {
      const main = this.locate(lat, lng).main;
      if (!main) return;
      const key = `${main.id}:${type}`;
      const s = stats.get(key) ?? { searching: 0, drivers: 0 };
      s[field] += 1;
      stats.set(key, s);
    };
    searching.forEach((t) => bump(t.pickupLat, t.pickupLng, t.serviceType, 'searching'));
    drivers.forEach((d) => bump(d.lastLat!, d.lastLng!, d.serviceType, 'drivers'));

    const keys = new Set([...stats.keys(), ...this.demandLevel.keys()]);
    for (const key of keys) {
      const s = stats.get(key) ?? { searching: 0, drivers: 0 };
      const target = this.targetLevel(s.searching, s.drivers);
      const current = this.demandLevel.get(key) ?? 0;
      const next = target > current ? current + 1 : target < current ? current - 1 : current;
      if (next === 0) this.demandLevel.delete(key); else this.demandLevel.set(key, next);
    }
    this.demandStats = stats;
  }

  private targetLevel(searching: number, drivers: number) {
    // Needs a real queue before any demand surge kicks in.
    if (searching < 3) return 0;
    const ratio = searching / Math.max(drivers, 0.5);
    if (ratio >= 4) return 4;
    if (ratio >= 3) return 3;
    if (ratio >= 2) return 2;
    if (ratio >= 1.2) return 1;
    return 0;
  }

  private kigaliClock(now: Date) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Africa/Kigali', weekday: 'short', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'numeric', year: 'numeric', hourCycle: 'h23',
    }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
    const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
    const minute = Number(get('hour')) * 60 + Number(get('minute'));
    const date = Number(get('day')), month = Number(get('month')), year = Number(get('year'));
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return { day, minute, date, daysInMonth };
  }

  ruleApplies(rule: Rule, serviceType: string, zone: { mini: CachedZone | null; main: CachedZone | null }, now = new Date()) {
    if (!rule.active) return false;
    if (rule.startsAt && now < new Date(rule.startsAt)) return false;
    if (rule.endsAt && now >= new Date(rule.endsAt)) return false;
    if (!rule.serviceTypes.includes('ALL') && !rule.serviceTypes.includes(serviceType)) return false;
    if (rule.zoneId && rule.zoneId !== zone.mini?.id && rule.zoneId !== zone.main?.id) return false;
    const city = zone.main?.city ?? zone.mini?.city;
    if (rule.city && (!city || city.toLowerCase() !== rule.city.toLowerCase())) return false;

    const clock = this.kigaliClock(now);
    let day = clock.day;
    let date = clock.date;
    if (rule.startMinute != null && rule.endMinute != null) {
      const wraps = rule.startMinute > rule.endMinute;
      const inside = wraps
        ? clock.minute >= rule.startMinute || clock.minute < rule.endMinute
        : clock.minute >= rule.startMinute && clock.minute < rule.endMinute;
      if (!inside) return false;
      // The after-midnight part of an overnight window belongs to the
      // evening it started on (Saturday 01:00 is still "Friday night").
      if (wraps && clock.minute < rule.endMinute) { day = (day + 6) % 7; date -= 1; }
    }
    if (rule.daysOfWeek.length && !rule.daysOfWeek.includes(day)) return false;
    if (rule.lastWeekOfMonthOnly && date < 1) return false;
    if (rule.lastWeekOfMonthOnly && date <= clock.daysInMonth - 7) return false;
    return true;
  }

  /** Minutes left in a rule's current window, or null when it has no known end. */
  private minutesLeft(rule: Rule, now: Date): number | null {
    const out: number[] = [];
    if (rule.endsAt) out.push(Math.max(1, Math.ceil((new Date(rule.endsAt).getTime() - now.getTime()) / 60_000)));
    if (rule.startMinute != null && rule.endMinute != null) {
      const m = this.kigaliClock(now).minute;
      out.push(Math.max(1, (rule.endMinute - m + 1440) % 1440));
    }
    return out.length ? Math.min(...out) : null;
  }

  quote(lat: number, lng: number, serviceType: ServiceType | string, now = new Date()): SurgeQuote {
    const zone = this.locate(lat, lng);
    const base: SurgeQuote = { multiplier: 1, reason: null, label: null, zoneId: zone.mini?.id ?? zone.main?.id ?? null, zoneName: zone.mini?.name ?? zone.main?.name ?? null };
    if (!this.settings.enabled) return base;

    let best = 1;
    let reason: string | null = null;
    let endsIn: number | null = null;
    for (const rule of this.rules) {
      if (rule.multiplier > best && this.ruleApplies(rule, String(serviceType), zone, now)) {
        best = rule.multiplier;
        reason = rule.reason;
        endsIn = this.minutesLeft(rule, now);
      }
    }
    if (this.settings.demandEnabled && zone.main) {
      const level = this.demandLevel.get(`${zone.main.id}:${serviceType}`) ?? 0;
      if (DEMAND_LEVELS[level] > best) { best = DEMAND_LEVELS[level]; reason = 'DEMAND'; endsIn = null; }
    }
    const cap = serviceType === 'BIKE' ? this.settings.bikeMaxMultiplier : this.settings.maxMultiplier;
    const multiplier = Math.round(Math.min(best, Math.max(1, cap)) * 100) / 100;
    if (multiplier <= 1) return base;
    return { ...base, multiplier, reason, label: REASON_LABELS[reason ?? 'MANUAL'] ?? 'Busy period', endsInMinutes: endsIn };
  }

  // ── Driver map ───────────────────────────────────────────────────────
  // Where fares are boosted right now, for one vehicle type. Main zones
  // always; a mini zone only when it's boosted above its main zone.
  driverMap(serviceType: string) {
    const now = new Date();
    const out: Array<{ id: string; name: string; level: string; boundary: any; centre: { lat: number; lng: number }; multiplier: number; label: string | null; raining: boolean }> = [];
    const mainMult = new Map<string, number>();
    for (const z of this.zones.filter((z) => z.level === 'MAIN')) {
      const c = this.centroid(z.boundary);
      if (!c) continue;
      const q = this.quote(c.lat, c.lng, serviceType, now);
      mainMult.set(z.id, q.multiplier);
      out.push({ id: z.id, name: z.name, level: 'MAIN', boundary: q.multiplier > 1 ? z.boundary : null, centre: c, multiplier: q.multiplier, label: q.label, raining: !!this.weather.get(z.id)?.raining });
    }
    for (const z of this.zones.filter((z) => z.level === 'MINI')) {
      const c = this.centroid(z.boundary);
      if (!c) continue;
      const q = this.quote(c.lat, c.lng, serviceType, now);
      if (q.multiplier > (mainMult.get(z.parentZoneId ?? '') ?? 1)) {
        out.push({ id: z.id, name: z.name, level: 'MINI', boundary: z.boundary, centre: c, multiplier: q.multiplier, label: q.label, raining: !!this.weather.get(z.parentZoneId ?? '')?.raining });
      }
    }
    return { serviceType, updatedAt: now.toISOString(), zones: out.sort((a, b) => b.multiplier - a.multiplier) };
  }

  // ── Dispatch metrics ─────────────────────────────────────────────────
  // Per main zone over the last N hours: how many rides were asked for, how
  // many got a driver, how long that took, and how many died unmatched.
  async dispatchMetrics(hours = 24) {
    const h = Math.min(Math.max(Number(hours) || 24, 1), 24 * 31);
    const since = new Date(Date.now() - h * 3600_000);
    const trips = await this.prisma.trip.findMany({
      where: { requestedAt: { gte: since } },
      select: { pickupLat: true, pickupLng: true, status: true, requestedAt: true, acceptedAt: true, arrivedAt: true, surgeMultiplier: true, serviceType: true },
      take: 50_000,
    });
    const mains = this.zones.filter((z) => z.level === 'MAIN');
    type Row = { zoneId: string; zoneName: string; requested: number; matched: number; completed: number; noDriver: number; customerCancelled: number; driverCancelled: number; surged: number; acceptSecs: number[]; pickupMins: number[] };
    const rows = new Map<string, Row>();
    const row = (id: string, name: string) => rows.get(id) ?? rows.set(id, { zoneId: id, zoneName: name, requested: 0, matched: 0, completed: 0, noDriver: 0, customerCancelled: 0, driverCancelled: 0, surged: 0, acceptSecs: [], pickupMins: [] }).get(id)!;
    for (const t of trips) {
      const z = mains.find((m) => pointInBoundary(t.pickupLng, t.pickupLat, m.boundary));
      const r = z ? row(z.id, z.name) : row('outside', 'Outside zones');
      r.requested++;
      if (t.acceptedAt) {
        r.matched++;
        r.acceptSecs.push((t.acceptedAt.getTime() - t.requestedAt.getTime()) / 1000);
        if (t.arrivedAt) r.pickupMins.push((t.arrivedAt.getTime() - t.acceptedAt.getTime()) / 60000);
      }
      if (t.status === TripStatus.RIDE_COMPLETED) r.completed++;
      if (t.status === TripStatus.NO_DRIVER_FOUND) r.noDriver++;
      if (t.status === TripStatus.CUSTOMER_CANCELLED) r.customerCancelled++;
      if (t.status === TripStatus.DRIVER_CANCELLED) r.driverCancelled++;
      if ((t.surgeMultiplier ?? 1) > 1) r.surged++;
    }
    const median = (a: number[]) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
    const p90 = (a: number[]) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * 0.9))]; };
    const round = (v: number | null, d = 0) => (v === null ? null : Math.round(v * 10 ** d) / 10 ** d);
    const shape = (r: Row) => ({
      zoneId: r.zoneId, zoneName: r.zoneName, requested: r.requested, matched: r.matched, completed: r.completed,
      noDriver: r.noDriver, customerCancelled: r.customerCancelled, driverCancelled: r.driverCancelled, surged: r.surged,
      matchRate: r.requested ? round((r.matched / r.requested) * 100, 1) : null,
      medianAcceptSecs: round(median(r.acceptSecs)), p90AcceptSecs: round(p90(r.acceptSecs)),
      medianPickupMins: round(median(r.pickupMins), 1),
    });
    const all = [...rows.values()];
    const total: Row = all.reduce((acc, r) => {
      (['requested', 'matched', 'completed', 'noDriver', 'customerCancelled', 'driverCancelled', 'surged'] as const).forEach((k) => (acc[k] += r[k]));
      acc.acceptSecs.push(...r.acceptSecs); acc.pickupMins.push(...r.pickupMins); return acc;
    }, { zoneId: 'all', zoneName: 'All zones', requested: 0, matched: 0, completed: 0, noDriver: 0, customerCancelled: 0, driverCancelled: 0, surged: 0, acceptSecs: [], pickupMins: [] } as Row);
    const online = await this.prisma.driver.count({ where: { onlineStatus: { in: [DriverOnlineStatus.ONLINE, DriverOnlineStatus.BUSY] } } }).catch(() => null);
    return { hours: h, since: since.toISOString(), driversOnlineNow: online, total: shape(total), zones: all.map(shape).sort((a, b) => b.requested - a.requested) };
  }

  // ── Admin ────────────────────────────────────────────────────────────
  async overview() {
    const [rules, settings] = await Promise.all([
      this.prisma.surgeRule.findMany({ orderBy: [{ active: 'desc' }, { createdAt: 'asc' }] }),
      this.prisma.surgeSettings.findUnique({ where: { id: 'default' } }),
    ]);
    const now = new Date();
    const mains = this.zones.filter((z) => z.level === 'MAIN');
    const zones = mains.map((z) => {
      const perType = (['BIKE', 'ECONOMY', 'COMFORT'] as const).map((type) => {
        const stats = this.demandStats.get(`${z.id}:${type}`) ?? { searching: 0, drivers: 0 };
        const centre = this.centroid(z.boundary);
        const q = centre ? this.quote(centre.lat, centre.lng, type, now) : null;
        return { serviceType: type, ...stats, demandMultiplier: DEMAND_LEVELS[this.demandLevel.get(`${z.id}:${type}`) ?? 0], liveMultiplier: q?.multiplier ?? 1, reason: q?.label ?? null };
      });
      return { id: z.id, name: z.name, city: z.city, types: perType, weather: this.weather.get(z.id) ?? null };
    });
    return {
      settings,
      rules: rules.map((r) => ({ ...r, liveNow: this.isRuleLive(r as Rule, now) })),
      zones,
      allZones: this.zones.map((z) => ({ id: z.id, name: z.name, level: z.level, city: z.city, parentZoneId: z.parentZoneId })),
      demandLevels: DEMAND_LEVELS,
      weatherError: this.weatherError,
    };
  }

  private isRuleLive(rule: Rule, now: Date) {
    // A rule is "live" if it applies anywhere it targets right now (zone
    // and service type ignored for the badge).
    return this.ruleApplies({ ...rule, zoneId: null, city: null, serviceTypes: ['ALL'] }, 'ALL', { mini: null, main: null }, now);
  }

  private centroid(boundary: any): { lat: number; lng: number } | null {
    const ring: number[][] | undefined = boundary?.type === 'Polygon' ? boundary.coordinates?.[0] : boundary?.type === 'MultiPolygon' ? boundary.coordinates?.[0]?.[0] : undefined;
    if (!ring?.length) return null;
    const lng = ring.reduce((s, p) => s + p[0], 0) / ring.length;
    const lat = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    return pointInBoundary(lng, lat, boundary) ? { lat, lng } : { lat: ring[0][1], lng: ring[0][0] };
  }

  private cleanRule(body: any, partial = false) {
    const data: any = {};
    const num = (v: any) => (v === null || v === '' || v === undefined ? null : Number(v));
    if (!partial || body.name !== undefined) {
      const name = String(body.name ?? '').trim();
      if (!name) throw new BadRequestException('NAME_REQUIRED');
      data.name = name.slice(0, 80);
    }
    if (body.reason !== undefined) {
      const reason = String(body.reason).toUpperCase();
      if (!REASON_LABELS[reason] || reason === 'DEMAND') throw new BadRequestException('INVALID_REASON');
      data.reason = reason;
    }
    if (!partial || body.multiplier !== undefined) {
      const m = Number(body.multiplier);
      if (!Number.isFinite(m) || m < 1 || m > 3) throw new BadRequestException('MULTIPLIER_MUST_BE_1_TO_3');
      data.multiplier = Math.round(m * 100) / 100;
    }
    if (body.city !== undefined) data.city = body.city ? String(body.city).trim() : null;
    if (body.zoneId !== undefined) {
      if (body.zoneId && !this.zones.some((z) => z.id === body.zoneId)) throw new BadRequestException('UNKNOWN_ZONE');
      data.zoneId = body.zoneId || null;
    }
    if (body.serviceTypes !== undefined) {
      const types = (Array.isArray(body.serviceTypes) ? body.serviceTypes : [body.serviceTypes]).map((t: any) => String(t).toUpperCase());
      if (!types.length || types.some((t: string) => !['ALL', 'BIKE', 'ECONOMY', 'COMFORT'].includes(t))) throw new BadRequestException('INVALID_SERVICE_TYPES');
      data.serviceTypes = types.includes('ALL') ? ['ALL'] : types;
    }
    if (body.daysOfWeek !== undefined) {
      const days = (Array.isArray(body.daysOfWeek) ? body.daysOfWeek : []).map(Number);
      if (days.some((d: number) => !Number.isInteger(d) || d < 0 || d > 6)) throw new BadRequestException('INVALID_DAYS');
      data.daysOfWeek = [...new Set(days)].sort();
    }
    for (const key of ['startMinute', 'endMinute'] as const) {
      if (body[key] !== undefined) {
        const v = num(body[key]);
        if (v !== null && (!Number.isInteger(v) || v < 0 || v > 1439)) throw new BadRequestException('INVALID_TIME');
        data[key] = v;
      }
    }
    if ((data.startMinute == null) !== (data.endMinute == null) && (body.startMinute !== undefined || body.endMinute !== undefined) && !partial) {
      throw new BadRequestException('SET_BOTH_START_AND_END_TIME');
    }
    for (const key of ['startsAt', 'endsAt'] as const) {
      if (body[key] !== undefined) {
        const v = body[key] ? new Date(body[key]) : null;
        if (v && Number.isNaN(v.getTime())) throw new BadRequestException('INVALID_DATE');
        data[key] = v;
      }
    }
    if (body.lastWeekOfMonthOnly !== undefined) data.lastWeekOfMonthOnly = Boolean(body.lastWeekOfMonthOnly);
    if (body.active !== undefined) data.active = Boolean(body.active);
    return data;
  }

  async createRule(body: any, actorId: string) {
    const rule = await this.prisma.surgeRule.create({ data: { ...this.cleanRule(body), createdBy: actorId } });
    await this.audit(actorId, 'SURGE_RULE_CREATED', rule.id, rule);
    await this.reload();
    return rule;
  }

  async updateRule(id: string, body: any, actorId: string) {
    const rule = await this.prisma.surgeRule.update({ where: { id }, data: this.cleanRule(body, true) });
    await this.audit(actorId, 'SURGE_RULE_UPDATED', id, rule);
    await this.reload();
    return rule;
  }

  async deleteRule(id: string, actorId: string) {
    await this.prisma.surgeRule.delete({ where: { id } });
    await this.audit(actorId, 'SURGE_RULE_DELETED', id, {});
    await this.reload();
    return { ok: true };
  }

  /** One-tap, time-boxed surge for rain or an event. */
  async quickSurge(body: { reason: string; zoneId?: string | null; city?: string | null; multiplier?: number; hours?: number; name?: string }, actorId: string) {
    const reason = String(body.reason ?? 'RAIN').toUpperCase();
    const hours = Math.min(Math.max(Number(body.hours ?? 2), 0.5), 12);
    const multiplier = Number(body.multiplier ?? (reason === 'RAIN' ? 1.3 : reason === 'EVENT' ? 1.4 : 1.2));
    const zoneName = body.zoneId ? this.zones.find((z) => z.id === body.zoneId)?.name : null;
    const name = body.name?.trim() || `${REASON_LABELS[reason] ?? 'Surge'} — ${zoneName ?? body.city ?? 'all zones'}`;
    const now = new Date();
    return this.createRule({ name, reason, zoneId: body.zoneId ?? null, city: body.city ?? null, multiplier, serviceTypes: ['ALL'], startsAt: now, endsAt: new Date(now.getTime() + hours * 3_600_000) }, actorId);
  }

  async updateSettings(body: Partial<Settings>, actorId: string) {
    const data: any = { updatedBy: actorId };
    if (body.enabled !== undefined) data.enabled = Boolean(body.enabled);
    if (body.demandEnabled !== undefined) data.demandEnabled = Boolean(body.demandEnabled);
    if (body.weatherAutoRain !== undefined) data.weatherAutoRain = Boolean(body.weatherAutoRain);
    for (const key of ['maxMultiplier', 'bikeMaxMultiplier', 'rainMultiplier'] as const) {
      if (body[key] !== undefined) {
        const v = Number(body[key]);
        if (!Number.isFinite(v) || v < 1 || v > 3) throw new BadRequestException('CAP_MUST_BE_1_TO_3');
        data[key] = Math.round(v * 100) / 100;
      }
    }
    const settings = await this.prisma.surgeSettings.upsert({ where: { id: 'default' }, update: data, create: { id: 'default', ...data } });
    await this.audit(actorId, 'SURGE_SETTINGS_UPDATED', 'default', data);
    await this.reload();
    return settings;
  }

  private async audit(actorId: string, action: string, entityId: string, details: any) {
    try {
      await this.prisma.auditLog.create({ data: { actorId, action, entityType: 'SURGE', entityId, afterJson: JSON.stringify(details).slice(0, 4000) } });
    } catch {}
  }
}
