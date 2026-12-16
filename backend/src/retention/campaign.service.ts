import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { PushService } from '../push/push.service';
import { SmsService } from '../sms/sms.service';
import { DAY } from './retention.rules';
import { CustomerRow, RetentionService } from './retention.service';
import { CampaignConfig, DEFAULT_CAMPAIGN_CONFIG, STARTERS, TRIGGERS, TRIGGER_LABELS, eligibleFor, inQuietHours, isControl, lift, mergeCampaignConfig, rates, renderMessage } from './campaign.rules';

type U = { sub: string; role: string };
const CONVERSION_DAYS = 14;

@Injectable()
export class CampaignService {
  private log = new Logger('Campaigns');
  private running = false;
  constructor(private prisma: PrismaService, private retention: RetentionService, private push: PushService, private sms: SmsService) {}

  async config(): Promise<CampaignConfig> {
    const row = await this.prisma.supportConfig.findUnique({ where: { key: 'campaign-config' } });
    try { return mergeCampaignConfig(row ? JSON.parse(row.value) : null); } catch { return DEFAULT_CAMPAIGN_CONFIG; }
  }
  async setConfig(u: U, body: unknown) {
    const next = mergeCampaignConfig(body);
    await this.prisma.supportConfig.upsert({ where: { key: 'campaign-config' }, create: { key: 'campaign-config', value: JSON.stringify(next) }, update: { value: JSON.stringify(next) } });
    await this.prisma.auditLog.create({ data: { actorId: u.sub, action: 'RETENTION_CONFIG_CHANGED', entityType: 'SUPPORT_CONFIG', entityId: 'campaign-config', afterJson: JSON.stringify(next) } }).catch(() => undefined);
    return next;
  }

  // ---------- campaigns ----------
  private clean(body: any, partial = false) {
    const out: any = {};
    const str = (k: string, max: number) => { if (body[k] !== undefined) out[k] = String(body[k] ?? '').trim().slice(0, max); };
    str('name', 80); str('title', 80); str('body', 300); str('promoCode', 40); str('segment', 20);
    if (body.trigger !== undefined) { if (!TRIGGERS.includes(body.trigger)) throw new BadRequestException('Unknown trigger'); out.trigger = body.trigger; }
    if (body.channel !== undefined) { if (!['PUSH', 'SMS'].includes(body.channel)) throw new BadRequestException('Channel must be PUSH or SMS'); out.channel = body.channel; }
    if (body.controlPct !== undefined) out.controlPct = Math.max(0, Math.min(50, Math.round(Number(body.controlPct) || 0)));
    if (!partial) { for (const k of ['name', 'trigger', 'channel', 'title', 'body']) if (!out[k]) throw new BadRequestException(`${k} is required`); }
    if (out.trigger === 'SEGMENT' && !out.segment && !partial) throw new BadRequestException('Pick a segment');
    if (out.promoCode === '') out.promoCode = null;
    return out;
  }
  async create(u: U, body: any) {
    const data = this.clean(body);
    if (data.channel === 'SMS' && !(await this.config()).allowSms) throw new BadRequestException('SMS is switched off in the settings (it costs money per message)');
    return this.prisma.retentionCampaign.create({ data: { ...data, controlPct: data.controlPct ?? 10, createdById: u.sub } });
  }
  async update(u: U, id: string, body: any) {
    const cur = await this.prisma.retentionCampaign.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Campaign not found');
    const data = this.clean(body, true);
    if (body.status !== undefined) {
      if (!['DRAFT', 'ACTIVE', 'PAUSED'].includes(body.status)) throw new BadRequestException('Bad status');
      data.status = body.status;
      if (body.status === 'ACTIVE') {
        const next = { ...cur, ...data };
        if (next.channel === 'SMS' && !(await this.config()).allowSms) throw new BadRequestException('SMS is switched off in the settings');
        if (next.promoCode) {
          const promo = await this.prisma.promoCode.findFirst({ where: { code: next.promoCode.toUpperCase(), status: 'ACTIVE' } });
          if (!promo) throw new BadRequestException(`Promo code ${next.promoCode} was not found or is not active`);
          if (promo.maxUses == null) throw new BadRequestException('Give that promo code a maximum number of uses first, so the offer has a spending limit');
        } else if (/\{code\}/.test(next.body)) throw new BadRequestException('The message uses {code} but no promo code is set');
      }
    }
    const out = await this.prisma.retentionCampaign.update({ where: { id }, data });
    await this.prisma.auditLog.create({ data: { actorId: u.sub, action: 'RETENTION_CAMPAIGN_CHANGED', entityType: 'RETENTION_CAMPAIGN', entityId: id, afterJson: JSON.stringify({ ...data }) } }).catch(() => undefined);
    return out;
  }
  async createStarters(u: U) {
    const have = new Set((await this.prisma.retentionCampaign.findMany({ select: { trigger: true } })).map(c => c.trigger));
    const made: unknown[] = [];
    for (const s of STARTERS) if (!have.has(s.trigger)) made.push(await this.prisma.retentionCampaign.create({ data: { ...s, channel: 'PUSH', status: 'DRAFT', controlPct: 10, createdById: u.sub } }));
    return { created: made.length };
  }

  async list() {
    const [camps, sends, load] = await Promise.all([this.prisma.retentionCampaign.findMany({ orderBy: { createdAt: 'desc' } }), this.prisma.retentionSend.findMany({ select: { campaignId: true, userId: true, variant: true, status: true, createdAt: true } }), this.retention.load()]);
    return camps.map(c => {
      const mine = sends.filter(s => s.campaignId === c.id);
      const conv = (v: string) => { const g = mine.filter(s => s.variant === v); const hit = g.filter(s => (load.eventsBy.get(s.userId) ?? []).some(e => +e.at > +s.createdAt && +e.at <= +s.createdAt + CONVERSION_DAYS * DAY)).length; return rates(g.length, hit); };
      const test = conv('TEST'), control = conv('CONTROL');
      return { ...c, label: TRIGGER_LABELS[c.trigger as keyof typeof TRIGGER_LABELS] ?? c.trigger, stats: { sent: mine.filter(s => s.variant === 'TEST' && s.status === 'SENT').length, unreachable: mine.filter(s => s.status === 'UNREACHABLE').length, test, control, lift: lift(test, control), windowDays: CONVERSION_DAYS } };
    });
  }

  // Who would get this campaign right now (nothing is sent).
  async preview(id: string) {
    const c = await this.prisma.retentionCampaign.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Campaign not found');
    const { rows } = await this.retention.load();
    const done = new Set((await this.prisma.retentionSend.findMany({ where: { campaignId: id }, select: { userId: true } })).map(s => s.userId));
    const hits = rows.filter(r => !done.has(r.userId) && eligibleFor(c.trigger, r, c.segment, new Date()));
    return { eligibleNow: hits.length, sample: hits.slice(0, 5).map(r => ({ name: r.name, segment: r.segment, recencyDays: r.recencyDays })), example: renderMessage(c.body, { name: hits[0]?.name ?? 'Aline', code: c.promoCode }) };
  }
  async testSend(u: U, id: string) {
    const c = await this.prisma.retentionCampaign.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Campaign not found');
    if (c.channel === 'SMS') throw new BadRequestException('Test sends only work for push messages');
    const me = await this.prisma.user.findUnique({ where: { id: u.sub }, select: { firstName: true } });
    const r = await this.push.sendToUser(u.sub, { title: c.title, body: renderMessage(c.body, { name: me?.firstName, code: c.promoCode }) }, { type: 'retention_test' });
    return { sent: r.sent };
  }

  // ---------- the scheduled run ----------
  @Interval(15 * 60_000)
  async run() {
    if (this.running) return;
    this.running = true;
    try { await this.runOnce(new Date()); } catch (e) { this.log.warn(`run: ${(e as Error).message}`); } finally { this.running = false; }
  }
  async runOnce(now: Date) {
    const cfg = await this.config();
    if (inQuietHours(now, cfg)) return { skipped: 'quiet hours' };
    const camps = await this.prisma.retentionCampaign.findMany({ where: { status: 'ACTIVE' } });
    if (!camps.length) return { sent: 0 };
    const { rows } = await this.retention.load(true);
    const weekAgo = new Date(+now - 7 * DAY);
    const recent = await this.prisma.retentionSend.groupBy({ by: ['userId'], where: { variant: 'TEST', status: 'SENT', createdAt: { gte: weekAgo } }, _count: { _all: true } });
    const weekly = new Map<string, number>(recent.map(r => [r.userId, Number((r as any)._count?._all ?? 0)] as [string, number]));
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    let smsThisMonth = await this.prisma.retentionSend.count({ where: { channel: 'SMS', status: 'SENT', createdAt: { gte: monthStart } } });
    let budget = cfg.maxPerRun, sent = 0;
    for (const c of camps) {
      if (budget <= 0) break;
      const done = new Set((await this.prisma.retentionSend.findMany({ where: { campaignId: c.id }, select: { userId: true } })).map(s => s.userId));
      for (const r of rows) {
        if (budget <= 0) break;
        if (done.has(r.userId) || !eligibleFor(c.trigger, r, c.segment, now)) continue;
        const control = isControl(r.userId, c.id, c.controlPct);
        if (!control) {
          if ((weekly.get(r.userId) ?? 0) >= cfg.weeklyCap) continue; // frequency cap: try again on a later run
          if (c.channel === 'SMS' && (!cfg.allowSms || (smsThisMonth + 1) * cfg.smsCostRwf > cfg.monthlySmsBudgetRwf)) continue;
        }
        const status = control ? 'HELD_BACK' : await this.deliver(c, r);
        await this.prisma.retentionSend.create({ data: { campaignId: c.id, userId: r.userId, variant: control ? 'CONTROL' : 'TEST', channel: c.channel, status } }).catch(() => undefined);
        if (!control) { budget--; if (status === 'SENT') { sent++; weekly.set(r.userId, (weekly.get(r.userId) ?? 0) + 1); if (c.channel === 'SMS') smsThisMonth++; } }
      }
    }
    return { sent };
  }
  private async deliver(c: { channel: string; title: string; body: string; promoCode: string | null; id: string }, r: CustomerRow): Promise<string> {
    const text = renderMessage(c.body, { name: r.name, code: c.promoCode });
    try {
      if (c.channel === 'SMS') return (await this.sms.send(r.phone, text)) ? 'SENT' : 'UNREACHABLE';
      const out = await this.push.sendToUser(r.userId, { title: c.title, body: text }, { type: 'retention', campaignId: c.id });
      return out.sent > 0 ? 'SENT' : 'UNREACHABLE';
    } catch { return 'UNREACHABLE'; }
  }
}
