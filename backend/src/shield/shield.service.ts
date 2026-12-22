import { Injectable, Logger, OnModuleInit, UnauthorizedException, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';
import { createHash, randomBytes } from 'crypto';
import { EventEmitter } from 'events';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { PushService } from '../push/push.service';
import { SecurityService, ShieldFeed } from '../security/security.service';
import { overallLevel, sha256, shouldPush } from './shield.rules';

export type LiveEvent = { id: string; type: string; severity: string; ip: string | null; path: string | null; detail: string | null; createdAt: Date | string; source?: string };

/** Zana Shield: the view-only security monitor. Devices pair once with a code, then only read. */
@Injectable()
export class ShieldService implements OnModuleInit {
  private log = new Logger('Shield');
  readonly bus = new EventEmitter();
  private lastPush = new Map<string, number>();
  private lastMail = new Map<string, number>();
  private mailTimes: number[] = [];

  constructor(private prisma: PrismaService, private push: PushService, private email: EmailService, private security: SecurityService, private config: ConfigService) {
    this.bus.setMaxListeners(200);
  }

  onModuleInit() {
    ShieldFeed.onEvent = (e) => { this.publish(e); };
  }

  // ── pairing (no accounts: a one-time code links a phone) ──────────────
  async createPairing(label: string, hours = 24) {
    const code = randomBytes(9).toString('base64url').replace(/[-_]/g, 'x').toUpperCase().slice(0, 12);
    const pretty = `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8, 12)}`;
    await this.prisma.shieldPairing.create({ data: { label: label.slice(0, 60) || 'Device', codeHash: sha256(code), expiresAt: new Date(Date.now() + hours * 3600_000) } });
    return { code: pretty, expiresInHours: hours };
  }

  async pair(codeRaw: string, fcmToken?: string) {
    const code = String(codeRaw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length < 10) throw new BadRequestException('Invalid code');
    const row = await this.prisma.shieldPairing.findUnique({ where: { codeHash: sha256(code) } });
    if (!row || row.usedAt || row.expiresAt < new Date()) throw new BadRequestException('Invalid or expired code');
    const token = 'zs_' + randomBytes(32).toString('hex');
    const device = await this.prisma.shieldDevice.create({ data: { label: row.label, tokenHash: sha256(token), fcmToken: fcmToken || null } });
    await this.prisma.shieldPairing.update({ where: { id: row.id }, data: { usedAt: new Date() } });
    await this.security.record('SHIELD_PAIRED', 'INFO', undefined, '/shield/pair', `Device paired: ${row.label}`);
    return { accessToken: token, deviceId: device.id, label: device.label };
  }

  async authenticate(token: string) {
    if (!token || !token.startsWith('zs_')) throw new UnauthorizedException();
    const d = await this.prisma.shieldDevice.findUnique({ where: { tokenHash: sha256(token) } });
    if (!d || d.revokedAt) throw new UnauthorizedException();
    if (Date.now() - d.lastSeenAt.getTime() > 60_000) void this.prisma.shieldDevice.update({ where: { id: d.id }, data: { lastSeenAt: new Date() } }).catch(() => {});
    return d;
  }

  setFcmToken(deviceId: string, fcmToken: string) {
    return this.prisma.shieldDevice.update({ where: { id: deviceId }, data: { fcmToken: String(fcmToken).slice(0, 4096) } });
  }

  listDevices() {
    return this.prisma.shieldDevice.findMany({ select: { id: true, label: true, lastSeenAt: true, revokedAt: true, createdAt: true }, orderBy: { createdAt: 'desc' } });
  }

  async revoke(id: string) {
    await this.prisma.shieldDevice.update({ where: { id }, data: { revokedAt: new Date(), fcmToken: null } });
    return { ok: true };
  }

  // ── what the app shows ────────────────────────────────────────────────
  async status() {
    const now = Date.now();
    const since24 = new Date(now - 24 * 3600_000);
    const since1h = new Date(now - 3600_000);
    const [bySev, high1h, blockedNow, beats, last] = await Promise.all([
      this.prisma.securityEvent.groupBy({ by: ['severity'], where: { createdAt: { gte: since24 } }, _count: { _all: true } }),
      this.prisma.securityEvent.count({ where: { severity: 'HIGH', createdAt: { gte: since1h } } }),
      this.prisma.blockedIp.count({ where: { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] } }),
      this.prisma.shieldHeartbeat.findMany(),
      this.prisma.securityEvent.findFirst({ orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
    ]);
    const sev = Object.fromEntries(bySev.map((r) => [r.severity, r._count._all]));
    const sources = beats.map((b) => ({ source: b.source, ok: b.ok && now - b.updatedAt.getTime() < 4 * 60_000, silent: now - b.updatedAt.getTime() >= 4 * 60_000, detail: b.detail, updatedAt: b.updatedAt, metrics: safeJson(b.metrics) }));
    return {
      level: overallLevel({ high1h, sourcesDown: sources.filter((s) => !s.ok).length }),
      api: 'ok',
      last24h: { high: sev.HIGH || 0, warn: sev.WARN || 0, info: sev.INFO || 0 },
      high1h, blockedNow,
      lastEventAt: last?.createdAt ?? null,
      sources,
      protections: ['Field defence (scripts, SQL, phishing links, disguised files)', 'Auto-block of attackers', 'Login brute-force protection', 'Rate limiting', 'Cloudflare edge protection'],
      serverTime: new Date().toISOString(),
    };
  }

  events(q: { limit?: string; since?: string; severity?: string }) {
    const take = Math.min(Number(q.limit) || 100, 300);
    const since = q.since ? new Date(q.since) : undefined;
    return this.prisma.securityEvent.findMany({
      where: { ...(q.severity ? { severity: q.severity } : {}), ...(since && !isNaN(+since) ? { createdAt: { gt: since } } : {}) },
      orderBy: { createdAt: 'desc' }, take,
      select: { id: true, type: true, severity: true, ip: true, path: true, detail: true, createdAt: true },
    });
  }

  // ── real time: every event goes to open apps, and urgent ones wake phones ──
  publish(e: LiveEvent) {
    this.bus.emit('event', e);
    if (shouldPush(e.severity, e.type)) { void this.pushAlert(e); void this.emailAlert(e); }
  }

  /** Urgent events are also emailed to the people in SHIELD_ALERT_EMAILS (comma separated). At most one per event type per 5 minutes and 20 an hour. */
  private async emailAlert(e: LiveEvent) {
    try {
      const to = (this.config.get<string>('SHIELD_ALERT_EMAILS') || '').split(',').map((x) => x.trim()).filter((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));
      if (!to.length) return;
      const now = Date.now();
      if (now - (this.lastMail.get(e.type) || 0) < 5 * 60_000) return;
      this.mailTimes = this.mailTimes.filter((t) => now - t < 3600_000);
      if (this.mailTimes.length >= 20) return;
      this.lastMail.set(e.type, now); this.mailTimes.push(now);
      const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
      const title = titleFor(e);
      const html = `<div style="font-family:system-ui,sans-serif;max-width:520px"><h2 style="color:#b91c1c;margin:0 0 8px">${esc(title)}</h2>`
        + `<p style="margin:4px 0"><b>What:</b> ${esc((e.detail || e.type).slice(0, 300))}</p>`
        + (e.ip ? `<p style="margin:4px 0"><b>From:</b> ${esc(e.ip)}</p>` : '') + (e.path ? `<p style="margin:4px 0"><b>Where:</b> ${esc(e.path)}</p>` : '')
        + `<p style="margin:4px 0"><b>When:</b> ${esc(new Date(e.createdAt).toISOString())}</p>`
        + `<p style="color:#6b7280;font-size:12px;margin-top:16px">Zana Shield, powered by PROFIT T CYBERSECURITY. Open the Zana Shield app for the live view.</p></div>`;
      for (const addr of to) await this.email.send(addr, title, html);
    } catch (err: any) { this.log.warn(`email: ${err?.message}`); }
  }

  private async pushAlert(e: LiveEvent) {
    const key = e.type;
    if (Date.now() - (this.lastPush.get(key) || 0) < 60_000) return;
    this.lastPush.set(key, Date.now());
    try {
      const devices = await this.prisma.shieldDevice.findMany({ where: { revokedAt: null, fcmToken: { not: null } }, select: { id: true, fcmToken: true } });
      const title = titleFor(e);
      const body = (e.detail || e.type).slice(0, 140);
      for (const d of devices) {
        const r = await this.push.sendDataToToken(d.fcmToken!, { type: 'shield_alert', severity: e.severity, title, body, eventType: e.type, at: new Date().toISOString() }, { high: true, ttlSeconds: 120 });
        if (r === 'invalid') await this.prisma.shieldDevice.update({ where: { id: d.id }, data: { fcmToken: null } }).catch(() => {});
      }
    } catch (err: any) { this.log.warn(`push: ${err?.message}`); }
  }

  // ── writers: the watchdog and server agents report here with a shared token ──
  assertIngestToken(given?: string) {
    const expected = this.config.get<string>('SHIELD_INGEST_TOKEN');
    if (!expected || !given) throw new UnauthorizedException();
    const a = createHash('sha256').update(expected).digest();
    const b = createHash('sha256').update(String(given)).digest();
    if (!a.equals(b)) throw new UnauthorizedException();
  }

  async ingestEvent(b: { source?: string; type?: string; severity?: string; detail?: string; ip?: string; path?: string }) {
    const sev = b.severity === 'HIGH' ? 'HIGH' : b.severity === 'WARN' ? 'WARN' : 'INFO';
    const type = String(b.type || 'AGENT_EVENT').toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 40);
    await this.security.record(type, sev, b.ip, b.path, `${b.source ? `[${String(b.source).slice(0, 30)}] ` : ''}${b.detail || ''}`);
    return { ok: true };
  }

  async heartbeat(b: { source?: string; ok?: boolean; detail?: string; metrics?: unknown }) {
    const source = String(b.source || '').slice(0, 40);
    if (!source) throw new BadRequestException('source required');
    const prev = await this.prisma.shieldHeartbeat.findUnique({ where: { source } });
    const ok = b.ok !== false;
    await this.prisma.shieldHeartbeat.upsert({
      where: { source },
      create: { source, ok, detail: b.detail?.slice(0, 200) ?? null, metrics: b.metrics ? JSON.stringify(b.metrics).slice(0, 2000) : null },
      update: { ok, detail: b.detail?.slice(0, 200) ?? null, metrics: b.metrics ? JSON.stringify(b.metrics).slice(0, 2000) : null, updatedAt: new Date() },
    });
    if (prev && prev.ok !== ok) await this.security.record(ok ? 'SOURCE_RECOVERED' : 'SOURCE_DOWN', ok ? 'INFO' : 'HIGH', undefined, undefined, `${source}: ${b.detail || (ok ? 'back to normal' : 'problem reported')}`);
    return { ok: true };
  }

  /** A source that stops reporting is itself an alert. */
  @Interval(60_000)
  async watchSilence() {
    try {
      const rows = await this.prisma.shieldHeartbeat.findMany({ where: { ok: true, updatedAt: { lt: new Date(Date.now() - 4 * 60_000) } } });
      for (const r of rows) {
        await this.prisma.shieldHeartbeat.update({ where: { source: r.source }, data: { ok: false, detail: 'No report for 4 minutes' } });
        await this.security.record('SOURCE_DOWN', 'HIGH', undefined, undefined, `${r.source} stopped reporting`);
      }
    } catch { /* ignore */ }
  }
}

function safeJson(s: string | null) { try { return s ? JSON.parse(s) : null; } catch { return null; } }

function titleFor(e: LiveEvent): string {
  const map: Record<string, string> = {
    AUTO_BLOCK: 'Attacker blocked', FIELD_ATTACK: 'Attack payload refused', FIELD_PHISHING: 'Phishing link detected', FIELD_FILE: 'Dangerous file refused',
    SOURCE_DOWN: 'Server check failed', RATE_LIMITED: 'Traffic flood', AUTH_FAIL: 'Sign-in attacks',
  };
  return `Zana Shield: ${map[e.type] || e.type.replace(/_/g, ' ').toLowerCase()}`;
}
