import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../push/push.service';
import { THRESHOLDS, Window, autoBlockReason, blockDuration, isProtectedIp } from './security.rules';
import type { FieldFinding } from './field-shield.rules';

// Static handle so guards/filters outside Nest DI can report without constructor plumbing.
export const SecurityBus: { instance?: SecurityService } = {};
// Zana Shield listens here so every security event reaches the view-only app in real time.
export const ShieldFeed: { onEvent?: (e: { id: string; type: string; severity: string; ip: string | null; path: string | null; detail: string | null; createdAt: Date }) => void } = {};

@Injectable()
export class SecurityService implements OnModuleInit {
  private log = new Logger('Security');
  private blocked = new Map<string, number | null>(); // ip -> expiresAt ms (null = forever)
  private fails = new Window();
  private limited = new Window();
  private lastAlert = new Map<string, number>();
  private fieldHits = new Window();
  private fieldSeen = new Window();

  constructor(private prisma: PrismaService, private push: PushService) {}

  async onModuleInit() {
    SecurityBus.instance = this;
    await this.reload();
  }

  @Interval(30_000)
  async reload() {
    try {
      const rows = await this.prisma.blockedIp.findMany();
      const now = Date.now();
      const next = new Map<string, number | null>();
      for (const r of rows) {
        const exp = r.expiresAt ? r.expiresAt.getTime() : null;
        if (exp !== null && exp <= now) continue;
        next.set(r.ip, exp);
      }
      this.blocked = next;
    } catch (e) { this.log.warn(`reload: ${(e as Error).message}`); }
  }

  /** Called on every request: must be instant. */
  isBlocked(ip: string): boolean {
    const exp = this.blocked.get(ip);
    if (exp === undefined) return false;
    if (exp !== null && exp <= Date.now()) { this.blocked.delete(ip); return false; }
    return true;
  }

  async record(type: string, severity: 'INFO' | 'WARN' | 'HIGH', ip: string | undefined, path?: string, detail?: string, userId?: string) {
    try {
      const ev = await this.prisma.securityEvent.create({ data: { type, severity, ip: ip || null, path: path?.slice(0, 200) || null, detail: detail?.slice(0, 300) || null, userId: userId || null } });
      try { ShieldFeed.onEvent?.(ev as any); } catch { /* the live feed must never affect logging */ }
    } catch { /* never let logging break a request */ }
  }

  async authFail(ip: string, path: string, detail: string) {
    if (isProtectedIp(ip)) return;
    const n = this.fails.hit(ip);
    if (n === 1 || n % 5 === 0) await this.record('AUTH_FAIL', 'WARN', ip, path, detail);
    await this.maybeBlock(ip);
  }

  /** Something dangerous was typed or uploaded into a field. Logged once a minute per address and rule. */
  async fieldAttack(ip: string, path: string, findings: FieldFinding[], blocked: boolean) {
    const top = findings.find((f) => f.severity === 'HIGH') || findings[0];
    if (this.fieldSeen.hit(`${ip}|${top.rule}`, Date.now(), 60_000) === 1) {
      const type = top.kind === 'PHISHING' ? 'FIELD_PHISHING' : top.kind === 'FILE' ? 'FIELD_FILE' : 'FIELD_ATTACK';
      const rules = Array.from(new Set(findings.map((f) => f.rule))).slice(0, 4).join(', ');
      await this.record(type, top.severity === 'HIGH' ? 'HIGH' : 'WARN', ip, path, `${blocked ? 'Refused' : 'Seen'}: ${rules} (field ${top.field})`);
    }
    if (top.severity === 'HIGH' && !isProtectedIp(ip)) {
      const n = this.fieldHits.hit(ip);
      if (n >= 5 && !this.isBlocked(ip)) {
        await this.block(ip, `${n} attack payloads in 10 minutes`, 'AUTO', undefined, THRESHOLDS.blockMs);
        this.fieldHits.clear(ip);
        await this.record('AUTO_BLOCK', 'HIGH', ip, undefined, `${n} attack payloads in 10 minutes. Blocked for 1 h`);
        await this.alert('AUTO_BLOCK', `Zana security: blocked ${ip}`, 'Repeated attack payloads in form fields');
      }
    }
  }

  async rateLimited(ip: string, path: string) {
    if (isProtectedIp(ip)) return;
    const n = this.limited.hit(ip);
    if (n === 1 || n % 10 === 0) await this.record('RATE_LIMITED', 'WARN', ip, path, `${n} refused in 10 minutes`);
    await this.maybeBlock(ip);
  }

  private async maybeBlock(ip: string) {
    if (this.isBlocked(ip)) return;
    const reason = autoBlockReason(this.fails.count(ip), this.limited.count(ip));
    if (!reason) return;
    const since = new Date(Date.now() - 24 * 3600_000);
    const prior = await this.prisma.securityEvent.count({ where: { ip, type: 'AUTO_BLOCK', createdAt: { gte: since } } });
    const ms = blockDuration(prior);
    await this.block(ip, reason, 'AUTO', undefined, ms);
    this.fails.clear(ip); this.limited.clear(ip);
    await this.record('AUTO_BLOCK', 'HIGH', ip, undefined, `${reason}. Blocked for ${Math.round(ms / 3600_000)} h`);
    await this.alert('AUTO_BLOCK', `Zana security: blocked ${ip}`, reason);
  }

  async block(ip: string, reason: string, source: 'AUTO' | 'ADMIN', adminId?: string, ms?: number) {
    if (isProtectedIp(ip)) throw new Error('That address is internal and cannot be blocked');
    const expiresAt = ms ? new Date(Date.now() + ms) : null;
    await this.prisma.blockedIp.upsert({
      where: { ip },
      create: { ip, reason: reason.slice(0, 200), source, expiresAt, createdBy: adminId || null },
      update: { reason: reason.slice(0, 200), source, expiresAt, createdBy: adminId || null },
    });
    this.blocked.set(ip, expiresAt ? expiresAt.getTime() : null);
    if (source === 'ADMIN') await this.record('ADMIN_BLOCK', 'INFO', ip, undefined, reason, adminId);
  }

  async unblock(ip: string, adminId?: string) {
    await this.prisma.blockedIp.deleteMany({ where: { ip } });
    this.blocked.delete(ip); this.fails.clear(ip); this.limited.clear(ip);
    await this.record('ADMIN_UNBLOCK', 'INFO', ip, undefined, 'Unblocked', adminId);
    return { ok: true };
  }

  /** Tell the admins, at most once per kind every 15 minutes. */
  private async alert(kind: string, title: string, body: string) {
    const last = this.lastAlert.get(kind) || 0;
    if (Date.now() - last < 15 * 60_000) return;
    this.lastAlert.set(kind, Date.now());
    try {
      const admins = await this.prisma.user.findMany({ where: { role: 'ADMIN' as any }, select: { id: true } });
      await this.push.sendToUsers(admins.map((a) => a.id), { title, body });
    } catch { /* alerts are best effort */ }
  }

  async overview() {
    const since24 = new Date(Date.now() - 24 * 3600_000);
    const [events24, byType, blocked, top] = await Promise.all([
      this.prisma.securityEvent.count({ where: { createdAt: { gte: since24 } } }),
      this.prisma.securityEvent.groupBy({ by: ['type'], where: { createdAt: { gte: since24 } }, _count: { _all: true } }),
      this.prisma.blockedIp.count({ where: { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] } }),
      this.prisma.securityEvent.groupBy({ by: ['ip'], where: { createdAt: { gte: since24 }, ip: { not: null } }, _count: { _all: true }, orderBy: { _count: { ip: 'desc' } }, take: 8 }),
    ]);
    return {
      last24h: events24,
      blockedNow: blocked,
      byType: byType.map((t) => ({ type: t.type, count: t._count._all })),
      topAddresses: top.map((t) => ({ ip: t.ip, count: t._count._all, blocked: t.ip ? this.isBlocked(t.ip) : false })),
      rules: { authFailsToBlock: THRESHOLDS.authFails, rateLimitedToBlock: THRESHOLDS.rateLimited, windowMinutes: THRESHOLDS.windowMs / 60000, firstBlockHours: THRESHOLDS.blockMs / 3600000, repeatBlockHours: THRESHOLDS.repeatBlockMs / 3600000 },
    };
  }

  events(q: { type?: string; ip?: string; limit?: string }) {
    const take = Math.min(Number(q.limit) || 100, 300);
    return this.prisma.securityEvent.findMany({ where: { ...(q.type ? { type: q.type } : {}), ...(q.ip ? { ip: q.ip } : {}) }, orderBy: { createdAt: 'desc' }, take });
  }

  blockedList() {
    return this.prisma.blockedIp.findMany({ where: { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }, orderBy: { createdAt: 'desc' }, take: 200 });
  }

  @Interval(6 * 3600_000)
  async prune() {
    try {
      await this.prisma.securityEvent.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 30 * 24 * 3600_000) } } });
      await this.prisma.blockedIp.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    } catch { /* ignore */ }
  }
}
