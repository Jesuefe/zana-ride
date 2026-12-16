// Pure rules for lifecycle campaigns: who is eligible for which message, and the guardrails around sending.
import { DAY } from './retention.rules';

export const TRIGGERS = ['WELCOME', 'SECOND_ORDER', 'HABIT', 'WINBACK_14', 'WINBACK_30', 'WINBACK_60', 'RECOVERY', 'SEGMENT'] as const;
export type Trigger = (typeof TRIGGERS)[number];
export const TRIGGER_LABELS: Record<Trigger, string> = {
  WELCOME: 'Welcome: signed up, no first order yet', SECOND_ORDER: 'Second order: one order so far', HABIT: 'Habit: due around their usual time',
  WINBACK_14: 'Win-back: quiet for 14 days', WINBACK_30: 'Win-back: quiet for 30 days', WINBACK_60: 'Win-back: quiet for 60 days',
  RECOVERY: 'Recovery: after a bad experience', SEGMENT: 'Everyone in a chosen segment',
};

export type CampaignConfig = {
  quietStartHour: number; quietEndHour: number; // Kigali time; no messages from start until end
  weeklyCap: number; // marketing messages per customer per 7 days
  maxPerRun: number; // messages one scheduled run may send
  smsCostRwf: number; monthlySmsBudgetRwf: number; // SMS is paid; push is free
  allowSms: boolean;
};
export const DEFAULT_CAMPAIGN_CONFIG: CampaignConfig = { quietStartHour: 21, quietEndHour: 7, weeklyCap: 2, maxPerRun: 200, smsCostRwf: 25, monthlySmsBudgetRwf: 50000, allowSms: false };
export function mergeCampaignConfig(over: unknown): CampaignConfig {
  const out: any = { ...DEFAULT_CAMPAIGN_CONFIG };
  if (over && typeof over === 'object') {
    const num = (k: string, min: number, max: number) => { const v = Number((over as any)[k]); if (Number.isFinite(v) && v >= min && v <= max) out[k] = Math.round(v); };
    num('quietStartHour', 0, 23); num('quietEndHour', 0, 23); num('weeklyCap', 0, 14); num('maxPerRun', 1, 2000); num('smsCostRwf', 0, 1000); num('monthlySmsBudgetRwf', 0, 10_000_000);
    if (typeof (over as any).allowSms === 'boolean') out.allowSms = (over as any).allowSms;
  }
  return out;
}

const kigaliHour = (d: Date) => (d.getUTCHours() + 2) % 24;
export function inQuietHours(now: Date, c: Pick<CampaignConfig, 'quietStartHour' | 'quietEndHour'>): boolean {
  const h = kigaliHour(now);
  return c.quietStartHour === c.quietEndHour ? false : c.quietStartHour > c.quietEndHour ? h >= c.quietStartHour || h < c.quietEndHour : h >= c.quietStartHour && h < c.quietEndHour;
}

// A stable choice, so the same customer is always in the same group for the same campaign.
export function isControl(userId: string, campaignId: string, controlPct: number): boolean {
  let h = 2166136261;
  for (const ch of `${campaignId}:${userId}`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h % 100 < Math.max(0, Math.min(50, controlPct));
}

export type Cust = { marketingConsent: boolean; segment: string; signedUpAt: Date; orders: number; recencyDays: number | null; usualGapDays: number | null; flags: { bad: boolean; lowCsat: boolean } };
export function eligibleFor(trigger: string, c: Cust, segment: string | null, now = new Date()): boolean {
  if (!c.marketingConsent) return false;
  const rec = c.recencyDays;
  const signedDays = (+now - +c.signedUpAt) / DAY;
  switch (trigger) {
    case 'WELCOME': return c.orders === 0 && signedDays >= 0.8 && signedDays <= 7;
    case 'SECOND_ORDER': return c.orders === 1 && rec != null && rec >= 1 && rec <= 10;
    case 'HABIT': return c.orders >= 3 && c.usualGapDays != null && c.usualGapDays >= 3 && c.usualGapDays <= 45 && rec != null && rec >= Math.round(c.usualGapDays) && rec < Math.round(c.usualGapDays) + 2 && c.segment !== 'LOST';
    case 'WINBACK_14': return c.orders >= 1 && rec != null && rec >= 14 && rec < 30;
    case 'WINBACK_30': return c.orders >= 1 && rec != null && rec >= 30 && rec < 60;
    case 'WINBACK_60': return c.orders >= 1 && rec != null && rec >= 60 && rec < 90;
    case 'RECOVERY': return c.flags.bad || c.flags.lowCsat;
    case 'SEGMENT': return Boolean(segment) && c.segment === segment;
    default: return false;
  }
}

export function renderMessage(text: string, vars: { name?: string | null; code?: string | null }): string {
  const first = String(vars.name ?? '').trim().split(/\s+/)[0] || 'there';
  return text.replaceAll('{name}', first).replaceAll('{code}', vars.code ?? '').replace(/\s{2,}/g, ' ').trim();
}

export type Rates = { n: number; converted: number; ratePct: number | null };
export function rates(n: number, converted: number): Rates { return { n, converted, ratePct: n ? Math.round((converted / n) * 1000) / 10 : null }; }
// Lift = how much better the messaged group did than the group that got nothing.
export function lift(test: Rates, control: Rates): number | null { return test.ratePct != null && control.ratePct != null && control.n >= 5 ? Math.round((test.ratePct - control.ratePct) * 10) / 10 : null; }

export const STARTERS: { trigger: Trigger; name: string; title: string; body: string }[] = [
  { trigger: 'WELCOME', name: 'Welcome: first order', title: 'Welcome to Zana', body: 'Hi {name}, your first Zana ride or order is one tap away. Use code {code} on your first one.' },
  { trigger: 'SECOND_ORDER', name: 'Second order nudge', title: 'Order again on Zana', body: 'Hi {name}, thanks for ordering with Zana. Here is a little thank-you for your next one: {code}.' },
  { trigger: 'HABIT', name: 'Usual time reminder', title: 'Time for your usual?', body: 'Hi {name}, ready to order again? Zana is here when you are.' },
  { trigger: 'WINBACK_14', name: 'Win-back 14 days', title: 'We miss you', body: 'Hi {name}, it has been a while. Come back to Zana, we are ready when you are.' },
  { trigger: 'WINBACK_30', name: 'Win-back 30 days', title: 'A treat to come back', body: 'Hi {name}, we would love to see you again. Use code {code} on your next Zana order.' },
  { trigger: 'WINBACK_60', name: 'Win-back 60 days (last message)', title: 'Still here for you', body: 'Hi {name}, one last note from Zana: code {code} is waiting for you.' },
  { trigger: 'RECOVERY', name: 'Service recovery', title: 'Sorry about that', body: 'Hi {name}, we are sorry your last Zana experience fell short. Please accept {code} on your next one.' },
];
