import { Injectable, Logger, BadGatewayException, ServiceUnavailableException } from '@nestjs/common';
import { createDecipheriv, createHash } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';

type Json = Record<string, any>;

/**
 * Eversend mobile-money rails (Rwanda, RWF).
 * Credentials are the founder-managed, AES-256-GCM encrypted keys saved in the admin
 * "Eversend" page (PaymentProviderConfig). Tokens are cached in memory only.
 */
@Injectable()
export class EversendService {
  private readonly logger = new Logger(EversendService.name);
  private readonly baseUrl = 'https://api.eversend.co/v1';
  private token = '';
  private tokenExpiresAt = 0;
  private tokenStamp = 0;

  constructor(private readonly prisma: PrismaService) {}

  private decrypt(value: string) {
    const master = process.env.SETTINGS_ENCRYPTION_KEY;
    if (!master || master.length < 32) throw new ServiceUnavailableException('SETTINGS_ENCRYPTION_KEY_NOT_CONFIGURED');
    const [ivHex, tagHex, encHex] = String(value || '').split(':');
    if (!ivHex || !tagHex || !encHex) throw new ServiceUnavailableException('EVERSEND_CREDENTIAL_DECRYPTION_FAILED');
    const d = createDecipheriv('aes-256-gcm', createHash('sha256').update(master).digest(), Buffer.from(ivHex, 'hex'));
    d.setAuthTag(Buffer.from(tagHex, 'hex'));
    return Buffer.concat([d.update(Buffer.from(encHex, 'hex')), d.final()]).toString('utf8');
  }

  private async credentials() {
    const row = await this.prisma.paymentProviderConfig.findUnique({ where: { provider: 'EVERSEND' } });
    if (!row?.clientIdEncrypted || !row?.clientSecretEncrypted) throw new ServiceUnavailableException('EVERSEND_NOT_CONFIGURED');
    return { clientId: this.decrypt(row.clientIdEncrypted), clientSecret: this.decrypt(row.clientSecretEncrypted), environment: row.environment, stamp: row.credentialsRotatedAt ? row.credentialsRotatedAt.getTime() : 0 };
  }

  /** Eversend wants international format, e.g. +250788123456. */
  private normalizeRwandaPhone(phone: string): string {
    let digits = String(phone || '').replace(/\D/g, '');
    if (digits.startsWith('250')) digits = digits.slice(3);
    digits = digits.replace(/^0+/, '');
    if (digits.length !== 9 || !/^7\d{8}$/.test(digits)) throw new BadGatewayException('INVALID_RW_PHONE');
    return '+250' + digits;
  }

  private async authorize(force = false) {
    if (!force && this.token && Date.now() < this.tokenExpiresAt - 30_000) {
      // A cached token must not outlive its keys: if they were revoked or rotated, drop it now.
      const cfg = await this.prisma.paymentProviderConfig.findUnique({ where: { provider: 'EVERSEND' }, select: { configured: true, credentialsRotatedAt: true } });
      const stamp = cfg?.credentialsRotatedAt ? cfg.credentialsRotatedAt.getTime() : 0;
      if (!cfg?.configured) { this.token = ''; this.tokenExpiresAt = 0; this.tokenStamp = 0; throw new ServiceUnavailableException('EVERSEND_NOT_CONFIGURED'); }
      if (stamp === this.tokenStamp) return this.token;
      this.token = ''; this.tokenExpiresAt = 0;
    }
    const c = await this.credentials();
    const res = await fetch(this.baseUrl + '/auth/token', { method: 'GET', headers: { clientId: c.clientId, clientSecret: c.clientSecret, Accept: 'application/json' } });
    const raw = await res.text();
    let data: Json = {};
    try { data = raw ? JSON.parse(raw) : {}; } catch { data = {}; }
    if (!res.ok || !data.token) throw new BadGatewayException('EVERSEND_AUTHENTICATION_FAILED');
    this.token = data.token;
    this.tokenStamp = c.stamp;
    const exp = Number(data.expires || 0);
    this.tokenExpiresAt = exp > 1e12 ? exp : exp > 1e9 ? exp * 1000 : Date.now() + 50 * 60_000;
    return this.token;
  }

  private async request(method: string, path: string, body?: Json, retry = true): Promise<Json> {
    const token = await this.authorize();
    const res = await fetch(this.baseUrl + path, {
      method,
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if ((res.status === 401 || res.status === 403) && retry) {
      await this.authorize(true);
      return this.request(method, path, body, false);
    }
    const raw = await res.text();
    let data: Json = {};
    try { data = raw ? JSON.parse(raw) : {}; } catch { data = { raw }; }
    if (!res.ok) {
      this.logger.warn(`Eversend ${method} ${path} -> ${res.status} ${String(data?.message || raw).slice(0, 200)}`);
      const err: any = new BadGatewayException(String(data?.message || 'Eversend request failed'));
      err.eversendStatus = res.status;
      throw err;
    }
    return data;
  }

  private normalizeStatus(value: any): string {
    const s = String(value ?? 'pending').toLowerCase();
    if (['successful', 'success', 'succeeded', 'completed', 'processed', 'settled'].includes(s)) return 'successful';
    if (['failed', 'failure', 'rejected', 'declined', 'cancelled', 'canceled', 'refunded', 'expired'].includes(s)) return 'failed';
    return 'pending';
  }

  async getPublicSettings() {
    const c = await this.credentials();
    return {
      enabled: true,
      configured: true,
      environment: c.environment,
      baseUrl: this.baseUrl,
      mobileMoney: ['mtn', 'airtel'],
      cashin: true,
      cashout: true,
      webhookConfigured: Boolean(process.env.EVERSEND_WEBHOOK_SECRET),
    };
  }

  async testConnection() {
    await this.authorize(true);
    return { ok: true, provider: 'EVERSEND', environment: (await this.credentials()).environment, currency: 'RWF', cashin: true, cashout: true };
  }

  private extractRef(data: Json, fallback: string) {
    const d = data?.data ?? data;
    return String(d?.transaction?.transactionId ?? d?.transactionId ?? d?.transaction?.id ?? d?.id ?? d?.transactionRef ?? fallback);
  }
  private extractStatus(data: Json) {
    const d = data?.data ?? data;
    return this.normalizeStatus(d?.transaction?.status ?? d?.status);
  }

  /** True when Eversend refused a collection because the customer must confirm a one-time code first. */
  isOtpRequired(err: any) {
    return /otp|pinid/i.test(String(err?.message ?? ''));
  }

  /** Eversend texts a one-time code to the customer and returns a pinId to pair with it. */
  async requestCollectionOtp(phone: string) {
    const data = await this.request('POST', '/collections/otp', { phone: this.normalizeRwandaPhone(phone) });
    const d = data?.data ?? data;
    const pinId = d?.pinId ?? d?.pin_id ?? d?.id ?? d?.otp?.pinId ?? d?.otp?.id;
    this.logger.log(`Eversend OTP requested keys=${Object.keys(d || {}).join(',')} hasPinId=${Boolean(pinId)}`);
    if (!pinId) throw new BadGatewayException('EVERSEND_OTP_REQUEST_FAILED');
    return { pinId: String(pinId) };
  }

  /** Customer pays Zana (mobile-money collection). Pass otp when Eversend asked for a code. */
  async cashin(phone: string, amountRwf: number, reference: string, otp?: { pinId: string; pin: string }) {
    if (!Number.isInteger(amountRwf) || amountRwf <= 0) throw new BadGatewayException('INVALID_AMOUNT');
    const transactionRef = reference.replace(/[^A-Za-z0-9]/g, '').slice(0, 60);
    const data = await this.request('POST', '/collections/momo', {
      phone: this.normalizeRwandaPhone(phone),
      amount: amountRwf,
      country: 'RW',
      currency: 'RWF',
      transactionRef,
      ...(otp?.pinId && otp?.pin ? { otp: { pinId: otp.pinId, pin: String(otp.pin) } } : {}),
    });
    this.logger.log(`Eversend collection created ref=${transactionRef} keys=${Object.keys(data?.data ?? data).join(',')}`);
    return { ref: this.extractRef(data, transactionRef), status: this.extractStatus(data), amount: amountRwf, raw: data };
  }

  /** What Eversend would charge the customer on top of `amountRwf` for a mobile-money collection. */
  async collectionFee(amountRwf: number): Promise<{ charges: number; totalToPay: number }> {
    const data = await this.request('POST', '/collections/fees', { method: 'momo', currency: 'RWF', amount: amountRwf });
    const d = data?.data ?? data;
    const charges = Number(d?.charges);
    const totalToPay = Number(d?.total_to_pay);
    if (!Number.isFinite(charges) || !Number.isFinite(totalToPay)) throw new BadGatewayException('EVERSEND_FEE_QUOTE_FAILED');
    return { charges, totalToPay };
  }

  /**
   * The amount to ask Eversend for so that the customer's mobile money is debited exactly `entered`.
   * Eversend adds its fee on top of the collected amount, so asking for the full `entered` would debit
   * the customer more than they typed (for example 1,032 for a 1,000 top-up). Zana absorbs the fee
   * and recovers it through the wallet service charge.
   */
  async collectAmountForExactDebit(entered: number): Promise<number> {
    const MIN_COLLECT = 500; // Eversend's minimum load amount for RWF
    let collect = entered;
    try {
      const first = await this.collectionFee(entered);
      const estimate = Math.floor(entered / (1 + (entered > 0 ? first.charges / entered : 0)));
      // MTN rounds the customer's total UP to a whole franc (a quoted 1,000.008 is debited as 1,001).
      // Take the largest whole-franc amount whose rounded-up total does not exceed what was typed.
      let best = 0;
      for (let c = Math.max(1, estimate - 2); c <= estimate + 2 && c <= entered; c++) {
        const q = await this.collectionFee(c);
        if (Math.ceil(q.totalToPay - 1e-9) <= entered) best = c;
      }
      collect = best || Math.max(1, estimate - 1);
    } catch (e: any) {
      // Never fall back to charging the customer more than they typed: use the published 3.2% rate.
      this.logger.warn(`Eversend fee quote failed (${e?.message}); using 3.2% estimate`);
      collect = Math.floor(entered / 1.032);
    }
    return Math.max(1, Math.min(entered, Math.max(Math.round(collect), Math.min(entered, MIN_COLLECT))));
  }

  /** Zana pays a driver/merchant (quote, then execute). Recipient receives exactly amountRwf. */
  async cashout(phone: string, amountRwf: number, reference: string) {
    if (!Number.isInteger(amountRwf) || amountRwf <= 0) throw new BadGatewayException('INVALID_AMOUNT');
    const quote = await this.request('POST', '/payouts/quotation', {
      type: 'momo', amount: amountRwf, amountType: 'DESTINATION', sourceWallet: 'RWF', destinationCountry: 'RW', destinationCurrency: 'RWF',
    });
    const token = quote?.data?.token;
    if (!token) throw new BadGatewayException('EVERSEND_PAYOUT_QUOTE_FAILED');
    const transactionRef = reference.replace(/[^A-Za-z0-9]/g, '').slice(0, 60);
    const data = await this.request('POST', '/payouts', {
      token,
      firstName: 'Zana',
      lastName: 'Payout',
      country: 'RW',
      phoneNumber: this.normalizeRwandaPhone(phone),
      transactionRef,
    });
    this.logger.log(`Eversend payout created ref=${transactionRef} keys=${Object.keys(data?.data ?? data).join(',')}`);
    return { ref: this.extractRef(data, transactionRef), status: this.extractStatus(data), amount: amountRwf, raw: data };
  }

  // Eversend allows only 6 lookups per transaction per minute, and the apps poll often. Share one
  // answer across callers for a few seconds (longer once the result is final) and treat a 429 as "still pending".
  private txCache = new Map<string, { at: number; value: any }>();

  async getTransaction(ref: string) {
    const hit = this.txCache.get(ref);
    const final = hit && hit.value?.status !== 'pending';
    if (hit && Date.now() - hit.at < (final ? 10 * 60_000 : 12_000)) return hit.value;
    try {
      const value = await this.fetchTransaction(ref);
      this.txCache.set(ref, { at: Date.now(), value });
      if (this.txCache.size > 500) this.txCache.delete(this.txCache.keys().next().value as string);
      return value;
    } catch (e: any) {
      if (e?.eversendStatus === 429) return hit?.value ?? { ref, status: 'pending', kind: undefined, amount: 0, fee: 0, raw: {} };
      throw e;
    }
  }

  /** Look up by Eversend transactionId; fall back to matching our own transactionRef in recent transactions. */
  private async fetchTransaction(ref: string) {
    const pick = (t: Json) => ({ ref: String(t?.transactionId ?? t?.id ?? ref), status: this.normalizeStatus(t?.status), kind: t?.type, amount: Number(t?.amount ?? 0), fee: Number(t?.fee ?? 0), raw: t });
    try {
      const data = await this.request('GET', '/transactions/' + encodeURIComponent(ref));
      const t = data?.data?.transaction ?? data?.data ?? data;
      return pick(t);
    } catch (e: any) {
      if (e?.eversendStatus !== 404) throw e;
    }
    const list = await this.request('GET', '/transactions?limit=100');
    const rows: Json[] = list?.data?.transactions ?? [];
    const hit = rows.find(t => t?.transactionRef === ref || t?.transactionId === ref || t?.reference === ref);
    if (!hit) return { ref, status: 'pending', kind: undefined, amount: 0, fee: 0, raw: {} };
    return pick(hit);
  }
}
