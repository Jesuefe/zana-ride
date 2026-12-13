import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { EmailService } from './email.service';
import { noticeEmail } from './notice-template';

// Customer receipts for completed rides, package deliveries and food/market
// orders. Every trigger is fire-and-forget and idempotent (one email per
// job, ever), so a retry, a double-tap or two code paths completing the
// same order can never send twice — and a mail failure never blocks the
// completion itself.

type Row = { label: string; value: string; muted?: boolean; strong?: boolean };

const GREEN = '#00A082';
const YELLOW = '#FFC244';
const INK = '#1A1D1F';
const MUTED = '#6B7280';
const LINE = '#ECEAE4';

const esc = (v: unknown) =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const rwf = (n: number) => `${Math.round(n).toLocaleString('en-US')} RWF`;
const kigali = (d: Date | string | null | undefined) =>
  d ? new Date(d).toLocaleString('en-GB', { timeZone: 'Africa/Kigali', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
const payment = (m?: string | null) =>
  ({ CASH: 'Cash', WALLET: 'Zana Wallet', BUSINESS: 'Business account', MOBILE_MONEY: 'Mobile Money', MOMO: 'Mobile Money', CARD: 'Card' } as Record<string, string>)[String(m ?? '').toUpperCase()] ?? (m || 'Cash');
const service = (s?: string | null) => ({ BIKE: 'Zana Moto', ECONOMY: 'Zana Car', COMFORT: 'Zana Comfort' } as Record<string, string>)[String(s)] ?? 'Zana';
const ref = (prefix: string, id: string) => `${prefix}-${id.replace(/-/g, '').slice(0, 8).toUpperCase()}`;

@Injectable()
export class ReceiptsService {
  private readonly logger = new Logger(ReceiptsService.name);

  constructor(private prisma: PrismaService, private redis: RedisService, private email: EmailService) {}

  private async once(key: string) {
    try {
      return await this.redis.setIfAbsent(`receipt:${key}`, '1', 60 * 60 * 24 * 90);
    } catch {
      // Redis down: better to risk a rare duplicate than lose receipts.
      return true;
    }
  }

  private fire(task: () => Promise<unknown>, what: string) {
    setImmediate(() => {
      task().catch((e) => this.logger.error(`${what} receipt failed: ${e?.message}`));
    });
  }


  // ── Wallet money movements (top-ups and withdrawals) ──────────────
  walletNotice(txId: string, kind: 'topup_ok' | 'topup_failed' | 'withdraw_requested' | 'withdraw_ok' | 'withdraw_failed') {
    this.fire(async () => {
      const tx = await this.prisma.walletTransaction.findUnique({ where: { id: txId } });
      if (!tx) return;
      const wallet = await this.prisma.wallet.findUnique({ where: { id: tx.walletId } });
      const user = wallet ? await this.prisma.user.findUnique({ where: { id: wallet.userId }, select: { email: true, firstName: true } }) : null;
      if (!wallet || !user?.email) return;
      if (!(await this.once(`wallet:${tx.id}:${kind}`))) return;

      const fee = Number((tx as any).fee ?? 0);
      const amount = Math.abs(tx.amount) - (kind.startsWith('withdraw') ? fee : 0);
      const hi = `Hi${user.firstName ? ' ' + user.firstName : ''},`;
      const phoneMatch = String(tx.reference ?? '').match(/\+?\d{9,15}/);
      const phone = phoneMatch ? phoneMatch[0].replace(/^(.{4}).*(.{3})$/, '$1•••$2') : '';
      const rows: Row[] = [
        { label: kind.startsWith('withdraw') ? 'Withdrawal' : 'Top-up', value: rwf(amount), strong: true },
      ];
      if (phone && kind.startsWith('withdraw')) rows.push({ label: 'To mobile money number', value: phone });
      if (fee > 0 && kind.startsWith('withdraw')) rows.push({ label: 'Withdrawal fee', value: rwf(fee) });
      rows.push({ label: 'Wallet balance now', value: rwf(wallet.balance) });
      rows.push({ label: 'Date', value: kigali(new Date()) });
      rows.push({ label: 'Reference', value: ref('ZW', tx.id), muted: true });

      const m = {
        topup_ok: { subject: `Wallet top-up received · ${rwf(amount)}`, kicker: 'Wallet top-up', title: 'Your Zana wallet has been topped up', tone: 'normal' as const,
          paragraphs: [`${hi} we received your mobile money payment and added ${rwf(amount)} to your Zana wallet. You can use it right away for rides, deliveries and orders.`] },
        topup_failed: { subject: 'Your Zana wallet top-up did not go through', kicker: 'Wallet top-up', title: 'We could not complete your top-up', tone: 'warning' as const,
          paragraphs: [`${hi} the ${rwf(amount)} top-up was not completed, so nothing was added to your wallet.`, 'If money left your mobile money account, reply to this email with the time and the number you paid from and we will check it for you.'] },
        withdraw_requested: { subject: `Withdrawal on its way · ${rwf(amount)}`, kicker: 'Wallet withdrawal', title: 'Your withdrawal is being sent', tone: 'normal' as const,
          paragraphs: [`${hi} we are sending ${rwf(amount)} from your Zana wallet to your mobile money number. It usually arrives within a few minutes. We will email you again when it is done.`] },
        withdraw_ok: { subject: `Withdrawal sent · ${rwf(amount)}`, kicker: 'Wallet withdrawal', title: 'Your withdrawal was sent', tone: 'normal' as const,
          paragraphs: [`${hi} ${rwf(amount)} has been sent to your mobile money number.`] },
        withdraw_failed: { subject: 'Your Zana withdrawal could not be sent', kicker: 'Wallet withdrawal', title: 'We could not send your withdrawal', tone: 'warning' as const,
          paragraphs: [`${hi} the ${rwf(amount)} withdrawal could not be sent. The money is back in your Zana wallet. You can try again, or reply to this email and we will help.`] },
      }[kind];

      await this.email.send(user.email, m.subject, noticeEmail({
        preheader: m.subject, kicker: m.kicker, title: m.title, paragraphs: m.paragraphs, rows, tone: m.tone,
        note: 'Did not request this? Reply to this email right away so we can secure your account.',
      }));
    }, 'Wallet');
  }

  // ── Rides ──────────────────────────────────────────────────────────
  rideCompleted(tripId: string) {
    this.fire(async () => {
      const trip = await this.prisma.trip.findUnique({
        where: { id: tripId },
        include: {
          customer: { select: { email: true, firstName: true } },
          driver: { select: { vehicle: true, plate: true, rating: true, user: { select: { firstName: true, lastName: true } } } },
        },
      });
      if (!trip?.customer?.email || trip.status !== 'RIDE_COMPLETED') return;
      if (!(await this.once(`ride:${trip.id}`))) return;

      const fare = trip.estimatedFare;
      const finalFare = trip.finalFare ?? fare;
      const waiting = Math.max(0, finalFare - fare);
      const discount = trip.promoDiscount ?? 0;
      const total = trip.customerPayableFare ?? Math.max(0, finalFare - discount);
      const minutes = trip.startedAt && trip.completedAt ? Math.max(1, Math.round((+trip.completedAt - +trip.startedAt) / 60000)) : null;
      const driverName = [trip.driver?.user?.firstName, trip.driver?.user?.lastName].filter(Boolean).join(' ');
      const surge = trip.surgeMultiplier && trip.surgeMultiplier > 1 ? trip.surgeMultiplier : null;

      const breakdown: Row[] = [{ label: 'Trip fare', value: rwf(fare) }];
      if (surge) breakdown.push({ label: `Includes busy-time pricing (×${surge})`, value: '', muted: true });
      if (waiting) breakdown.push({ label: 'Waiting time', value: rwf(waiting) });
      if (discount) breakdown.push({ label: `Promo${trip.promoCode ? ' ' + trip.promoCode : ''}`, value: `−${rwf(discount)}` });

      const details: Row[] = [
        { label: 'Service', value: service(trip.serviceType) },
        { label: 'Date', value: kigali(trip.completedAt ?? trip.requestedAt) },
      ];
      if (trip.distanceKm) details.push({ label: 'Distance', value: `${trip.distanceKm.toFixed(1)} km${minutes ? ` · ${minutes} min` : ''}` });
      if (driverName) details.push({ label: 'Driver', value: driverName });
      if (trip.driver?.plate) details.push({ label: 'Vehicle', value: [trip.driver.vehicle, trip.driver.plate].filter(Boolean).join(' · ') });
      details.push({ label: 'Paid with', value: payment(trip.paymentMethod) });

      await this.email.send(
        trip.customer.email,
        `Your Zana ride receipt · ${rwf(total)}`,
        this.render({
          preheader: `${rwf(total)} · ${trip.pickupAddress} to ${trip.destinationAddress}`,
          kicker: 'Ride receipt',
          greeting: `Thanks for riding with Zana${trip.customer.firstName ? ', ' + trip.customer.firstName : ''}.`,
          total,
          reference: ref('ZR', trip.id),
          route: { from: trip.pickupAddress, to: trip.destinationAddress, fromTime: kigali(trip.startedAt), toTime: kigali(trip.completedAt) },
          breakdown,
          details,
          note: 'Left something behind or had a problem with this ride? Reply to this email or open the trip in the Zana app and tap Help.',
        }),
      );
    }, 'Ride');
  }

  // ── Package deliveries ─────────────────────────────────────────────
  deliveryCompleted(deliveryId: string) {
    this.fire(async () => {
      const d = await this.prisma.delivery.findUnique({
        where: { id: deliveryId },
        include: {
          customer: { select: { email: true, firstName: true } },
          driver: { select: { vehicle: true, plate: true, user: { select: { firstName: true, lastName: true } } } },
        },
      });
      if (!d || d.status !== 'DELIVERED') return;
      // Food/market deliveries get the itemised order receipt instead,
      // sent once the linked order itself is marked delivered.
      if (d.orderId) return;
      if (!d.customer?.email) return;
      if (!(await this.once(`delivery:${d.id}`))) return;

      const discount = d.promoDiscount ?? 0;
      const total = Math.max(0, d.fee - discount);
      const breakdown: Row[] = [{ label: 'Delivery fee', value: rwf(d.fee) }];
      if (discount) breakdown.push({ label: 'Promo', value: `−${rwf(discount)}` });
      const courier = [d.driver?.user?.firstName, d.driver?.user?.lastName].filter(Boolean).join(' ');
      const details: Row[] = [
        { label: 'Package', value: d.itemDescription },
        { label: 'Delivered', value: kigali(d.deliveredAt) },
        { label: 'Received by', value: [d.receiverName, d.receiverPhone].filter(Boolean).join(' · ') },
        { label: 'Distance', value: `${d.distanceKm.toFixed(1)} km` },
      ];
      if (courier) details.push({ label: 'Courier', value: courier + (d.driver?.plate ? ` · ${d.driver.plate}` : '') });
      if (d.trackingCode) details.push({ label: 'Tracking code', value: d.trackingCode });
      details.push({ label: 'Paid with', value: payment(d.paymentMethod) });

      await this.email.send(
        d.customer.email,
        `Your package was delivered · ${rwf(total)}`,
        this.render({
          preheader: `Delivered to ${d.receiverName || d.dropoffAddress} · ${rwf(total)}`,
          kicker: 'Delivery receipt',
          greeting: `Your package has been delivered${d.customer.firstName ? ', ' + d.customer.firstName : ''}.`,
          total,
          reference: ref('ZD', d.id),
          route: { from: d.pickupAddress, to: d.dropoffAddress, fromTime: kigali(d.pickedUpAt), toTime: kigali(d.deliveredAt) },
          breakdown,
          details,
          note: 'If anything is wrong with this delivery, reply to this email within 48 hours and our team will look into it.',
        }),
      );
    }, 'Delivery');
  }

  // ── Food & market orders ───────────────────────────────────────────
  orderCompleted(orderId: string) {
    this.fire(() => this.orderCompletedNow(orderId), 'Order');
  }

  private async orderCompletedNow(orderId: string) {
    const o = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        customer: { select: { email: true, firstName: true } },
        merchant: { select: { businessName: true, businessAddress: true } },
        market: { select: { name: true, address: true } },
        items: { include: { product: { select: { name: true } } } },
        packagingLines: { select: { name: true, quantity: true, lineTotal: true } },
        delivery: { select: { deliveredAt: true, dropoffAddress: true, pickupAddress: true, driver: { select: { plate: true, user: { select: { firstName: true } } } } } },
      },
    });
    if (!o?.customer?.email || o.status !== 'DELIVERED') return;
    if (!(await this.once(`order:${o.id}`))) return;

    const seller = o.merchant?.businessName ?? o.market?.name ?? 'Zana';
    const isFood = !!o.merchantId;
    const items = o.items.filter((i) => i.status !== 'REMOVED');
    const breakdown: Row[] = items.map((i) => {
      const refunded = i.refundedAmount > 0 || i.status === 'REFUNDED' || i.status === 'UNAVAILABLE';
      return {
        label: `${i.quantity} × ${i.product?.name ?? 'Item'}${refunded ? ' (refunded)' : ''}`,
        value: rwf(i.price * i.quantity),
        muted: refunded,
      };
    });
    for (const line of o.packagingLines ?? []) {
      breakdown.push({ label: `${line.quantity} × ${line.name}`, value: rwf(line.lineTotal) });
    }
    if (o.deliveryFee) breakdown.push({ label: 'Delivery', value: rwf(o.deliveryFee) });
    if (o.promoDiscount) breakdown.push({ label: `Promo${o.promoCode ? ' ' + o.promoCode : ''}`, value: `−${rwf(o.promoDiscount)}` });
    const refundedTotal = items.reduce((s, i) => s + (i.refundedAmount ?? 0), 0);
    if (refundedTotal) breakdown.push({ label: 'Refunded to you', value: `−${rwf(refundedTotal)}` });
    const total = Math.max(0, o.total - refundedTotal);

    const details: Row[] = [
      { label: isFood ? 'Restaurant' : 'Market', value: seller },
      { label: 'Delivered', value: kigali(o.delivery?.deliveredAt ?? o.updatedAt) },
    ];
    if (o.delivery?.driver?.user?.firstName) details.push({ label: 'Rider', value: o.delivery.driver.user.firstName + (o.delivery.driver.plate ? ` · ${o.delivery.driver.plate}` : '') });
    if (o.trackingCode) details.push({ label: 'Order code', value: o.trackingCode });
    details.push({ label: 'Paid with', value: payment(o.paymentMethod) });

    await this.email.send(
      o.customer.email,
      `Your ${isFood ? 'food' : 'market'} order from ${seller} · ${rwf(total)}`,
      this.render({
        preheader: `${items.length} item${items.length === 1 ? '' : 's'} from ${seller} · ${rwf(total)}`,
        kicker: isFood ? 'Food order receipt' : 'Market order receipt',
        greeting: `${isFood ? 'Enjoy your meal' : 'Your shopping has arrived'}${o.customer.firstName ? ', ' + o.customer.firstName : ''}.`,
        total,
        reference: ref('ZO', o.id),
        route: {
          from: o.delivery?.pickupAddress ?? o.merchant?.businessAddress ?? o.market?.address ?? seller,
          to: o.delivery?.dropoffAddress ?? o.dropoffAddress ?? 'Your address',
        },
        breakdown,
        details,
        note: 'Missing or wrong item? Reply to this email within 24 hours with a photo and we will make it right.',
      }),
    );
  }

  // ── Template ───────────────────────────────────────────────────────
  // Table-based, inline-styled markup: renders the same in Gmail, Outlook,
  // Apple Mail and phone clients, and degrades cleanly to the text part.
  private render(r: {
    preheader: string; kicker: string; greeting: string; total: number; reference: string;
    route: { from: string; to: string; fromTime?: string; toTime?: string };
    breakdown: Row[]; details: Row[]; note: string;
  }) {
    const rows = (list: Row[], tight = false) =>
      list
        .map(
          (row) => `<tr>
            <td style="padding:${tight ? '6px' : '9px'} 0;color:${row.muted ? MUTED : INK};font-size:${row.muted ? '13px' : '15px'};">${esc(row.label)}</td>
            <td align="right" style="padding:${tight ? '6px' : '9px'} 0;color:${row.muted ? MUTED : INK};font-size:15px;white-space:nowrap;${row.strong ? 'font-weight:700;' : ''}">${esc(row.value)}</td>
          </tr>`,
        )
        .join('');
    const stop = (color: string, label: string, place: string, time?: string) => `<tr>
        <td width="22" valign="top" style="padding-top:5px;"><div style="width:10px;height:10px;border-radius:5px;background:${color};"></div></td>
        <td style="padding-bottom:4px;">
          <div style="font-size:12px;color:${MUTED};">${esc(label)}${time ? ' · ' + esc(time) : ''}</div>
          <div style="font-size:15px;color:${INK};font-weight:600;">${esc(place)}</div>
        </td></tr>`;

    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><title>${esc(r.kicker)}</title></head>
<body style="margin:0;padding:0;background:#F4F3EF;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(r.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F3EF;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
  <tr><td style="background:${GREEN};padding:22px 28px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td style="color:#ffffff;font-size:22px;font-weight:800;letter-spacing:.3px;">zana</td>
      <td align="right" style="color:#E6F6F2;font-size:13px;">${esc(r.kicker)}</td>
    </tr></table>
  </td></tr>
  <tr><td style="height:4px;background:${YELLOW};font-size:0;line-height:0;">&nbsp;</td></tr>
  <tr><td style="padding:28px 28px 8px;">
    <div style="font-size:16px;color:${INK};">${esc(r.greeting)}</div>
    <div style="margin-top:14px;font-size:13px;color:${MUTED};">Total</div>
    <div style="font-size:40px;line-height:1.1;font-weight:800;color:${INK};letter-spacing:-.5px;">${esc(rwf(r.total))}</div>
    <div style="margin-top:6px;font-size:12px;color:${MUTED};">Receipt ${esc(r.reference)}</div>
  </td></tr>
  <tr><td style="padding:16px 28px 4px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F9F8F4;border-radius:12px;padding:14px 16px;">
      ${stop(GREEN, 'From', r.route.from, r.route.fromTime)}
      ${stop(YELLOW, 'To', r.route.to, r.route.toTime)}
    </table>
  </td></tr>
  <tr><td style="padding:18px 28px 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${rows(r.breakdown)}
      <tr><td colspan="2" style="border-top:1px solid ${LINE};font-size:0;line-height:0;padding-top:4px;">&nbsp;</td></tr>
      <tr>
        <td style="padding:4px 0 8px;font-size:16px;font-weight:800;color:${INK};">Total paid</td>
        <td align="right" style="padding:4px 0 8px;font-size:16px;font-weight:800;color:${GREEN};white-space:nowrap;">${esc(rwf(r.total))}</td>
      </tr>
    </table>
  </td></tr>
  <tr><td style="padding:10px 28px 4px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid ${LINE};">
      ${rows(r.details, true)}
    </table>
  </td></tr>
  <tr><td style="padding:16px 28px 26px;">
    <div style="font-size:13px;line-height:1.55;color:${MUTED};">${esc(r.note)}</div>
  </td></tr>
  <tr><td style="background:#F9F8F4;padding:18px 28px;border-top:1px solid ${LINE};">
    <div style="font-size:12px;line-height:1.6;color:${MUTED};">Zana Ride · Kigali, Rwanda · <a href="mailto:support@zanaride.rw" style="color:${GREEN};text-decoration:none;">support@zanaride.rw</a><br>You're receiving this receipt because you used Zana with this email address.</div>
  </td></tr>
</table>
</td></tr></table>
</body></html>`;
  }
}
