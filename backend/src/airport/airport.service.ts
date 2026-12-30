import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ZanaGateway } from '../gateway/zana.gateway';
import { WALLET_PAYER, chargeWallet, walletQuote } from '../wallet/wallet-pay.util';
import { PushService } from '../push/push.service';
import { EmailService } from '../email/email.service';
import { EversendService } from '../wallet/eversend.service';
import { FinanceControlService, topupRefundFeeFor } from '../finance/finance-control.service';
import { AIRPORT, TERMINAL, blockWindow, buildIcs, cancelRefund, clashes, dueReminder, reminderText, split } from './airport.util';

const clean = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const person = (u?: { firstName: string | null; lastName: string | null } | null) =>
  [u?.firstName, u?.lastName].filter(Boolean).join(' ') || 'Customer';
const when = (d: Date) => d.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kigali' });
type Staff = { userId: string; admin: boolean; accessRole: string };

@Injectable()
export class AirportService {
  constructor(
    private prisma: PrismaService,
    private gateway: ZanaGateway,
    private eversend: EversendService,
    private control: FinanceControlService,
    @Optional() private push?: PushService,
    @Optional() private email?: EmailService,
  ) {}

  // ───────────────────────── helpers ─────────────────────────

  private tell(userId: string | null | undefined, event: string, title: string, body: string, data: Record<string, any> = {}) {
    if (!userId) return;
    try { this.gateway.sendToUser(userId, event, { title, body, ...data }); } catch { /* the app sees it on its next refresh */ }
    this.push?.sendToUser(userId, { title, body }, { type: event, ...Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)])) }).catch(() => {});
  }

  private async tellAdmins(event: string, title: string, body: string, data: Record<string, any> = {}) {
    const admins = await this.prisma.user.findMany({ where: { role: { in: ['ADMIN', 'STAFF'] as any } }, select: { id: true }, take: 50 });
    for (const a of admins) this.tell(a.id, event, title, body, data);
  }

  who(u: { sub: string; role?: string; accessRole?: string }): Staff {
    return { userId: u.sub, admin: u.role === 'ADMIN', accessRole: u.accessRole ?? '' };
  }

  async config() {
    return this.prisma.airportConfig.upsert({ where: { id: 'default' }, create: { id: 'default' }, update: {} });
  }

  private async myDriver(userId: string) {
    const d = await this.prisma.driver.findUnique({ where: { userId } });
    if (!d) throw new ForbiddenException('NOT_A_DRIVER');
    if (!d.isAirportDriver) throw new ForbiddenException('NOT_AN_AIRPORT_DRIVER');
    return d;
  }

  private async credit(tx: any, userId: string, amount: number, reference: string, description: string) {
    if (!(amount > 0)) return;
    const w = await tx.wallet.upsert({ where: { userId }, create: { userId }, update: {} });
    if (await tx.walletTransaction.findFirst({ where: { walletId: w.id, reference } })) return;
    const after = await tx.wallet.update({ where: { id: w.id }, data: { balance: { increment: amount } } });
    await tx.walletTransaction.create({
      data: { walletId: w.id, amount, balanceBefore: after.balance - amount, balanceAfter: after.balance, reference, description, status: 'COMPLETED' },
    });
  }

  /** Records a refund owed to the rider. The rentals sweep pays RentalRefund rows out, so airport refunds share the same safe path. */
  private async enqueueRefund(db: any, bookingId: string, kind: string, amount: number, phone: string | null | undefined, chargeTransferFee = false) {
    if (!(amount > 0)) return;
    const fee = chargeTransferFee && phone !== WALLET_PAYER ? Math.min(amount, topupRefundFeeFor(amount, await this.control.getConfig())) : 0;
    await db.rentalRefund.upsert({
      where: { bookingId_kind: { bookingId, kind } },
      create: { bookingId, kind, amount, fee, phone: phone ?? '', status: phone ? 'PENDING' : 'FAILED', lastError: phone ? null : 'NO_PAYING_NUMBER' },
      update: {},
    });
  }

  private card(d: any) {
    return {
      id: d.id,
      name: person(d.user),
      photoUrl: d.photoUrl ?? null,
      rating: d.rating ?? 0,
      trips: d.totalTrips ?? 0,
      car: [d.vehicleColor, d.vehicleMake, d.vehicleModel].filter(Boolean).join(' ') || d.vehicle,
      bodyType: d.vehicleBodyType ?? null,
      plate: d.plate,
    };
  }

  private shape(b: any) {
    const d = b.driver;
    return {
      id: b.id, status: b.status, direction: b.direction,
      pickupAddress: b.pickupAddress, dropoffAddress: b.dropoffAddress,
      startAt: b.startAt, passengers: b.passengers, bags: b.bags, flightNo: b.flightNo ?? null,
      price: b.price, payFee: b.payFee ?? 0, paidAmount: b.paidAmount ?? 0, payState: b.payState ?? null,
      acceptedAt: b.acceptedAt, payBy: b.payBy, paidAt: b.paidAt, stillOnAt: b.stillOnAt ?? null,
      createdAt: b.createdAt, cancelReason: b.cancelReason ?? null,
      answerBy: (b.offers ?? []).find((o: any) => o.status === 'PENDING')?.expiresAt ?? null,
      driver: d ? { ...this.card(d), phone: ['ACCEPTED', 'PAID'].includes(b.status) ? d.user?.phone ?? null : null } : null,
      customer: b.customer ? { id: b.customer.id, name: person(b.customer), phone: b.customer.phone } : undefined,
    };
  }

  private readonly include = {
    driver: { include: { user: true } },
    customer: true,
    offers: { where: { status: 'PENDING' } },
  } as const;

  // ───────────────────────── finding drivers ─────────────────────────

  /** Airport drivers who are open, approved, and free around this pick-up time. */
  async availableDrivers(startAt: Date, opts: { vehicleType?: string | null; exclude?: string[] } = {}) {
    const w = blockWindow(startAt);
    const busy = await this.prisma.airportBooking.findMany({
      where: { driverId: { not: null }, status: { in: ['ACCEPTED', 'PAID'] }, startAt: { gte: new Date(w.from.getTime() - AIRPORT.BLOCK_AFTER_MIN * 60_000), lte: new Date(w.to.getTime() + AIRPORT.BLOCK_BEFORE_MIN * 60_000) } },
      select: { driverId: true, startAt: true },
    });
    const busyIds = new Set(busy.filter(b => clashes(b.startAt, startAt)).map(b => b.driverId as string));
    const rows = await this.prisma.driver.findMany({
      where: {
        isAirportDriver: true, airportOpen: true, isBicycle: false, approvalStatus: 'APPROVED' as any,
        id: { notIn: [...(opts.exclude ?? []), ...busyIds] },
        vehicles: { some: { status: 'APPROVED' } },
      },
      include: { user: true },
      orderBy: [{ rating: 'desc' }, { totalTrips: 'desc' }],
      take: 40,
    });
    const same = opts.vehicleType ? rows.filter(d => !d.vehicleBodyType || d.vehicleBodyType === opts.vehicleType) : rows;
    return same;
  }

  async listDrivers(startAtRaw: string) {
    const startAt = this.parseStart(startAtRaw);
    const [rows, cfg] = await Promise.all([this.availableDrivers(startAt), this.config()]);
    return { price: cfg.price, acceptMinutes: cfg.acceptMinutes, drivers: rows.map(d => this.card(d)) };
  }

  private parseStart(raw: unknown) {
    const d = new Date(String(raw ?? ''));
    if (isNaN(d.getTime())) throw new BadRequestException('INVALID_TIME');
    if (d.getTime() < Date.now() + AIRPORT.MIN_LEAD_MIN * 60_000) throw new BadRequestException('TOO_SOON');
    return d;
  }

  // ───────────────────────── offers ─────────────────────────

  private async makeOffer(bookingId: string, driverId: string) {
    const cfg = await this.config();
    const expiresAt = new Date(Date.now() + cfg.acceptMinutes * 60_000);
    const offer = await this.prisma.airportOffer.create({ data: { bookingId, driverId, expiresAt } });
    const b = await this.prisma.airportBooking.findUnique({ where: { id: bookingId } });
    const d = await this.prisma.driver.findUnique({ where: { id: driverId }, select: { userId: true } });
    if (b && d) {
      this.tell(d.userId, 'airport:offer', 'New airport ride', `${when(b.startAt)} · ${b.pickupAddress} to ${b.dropoffAddress}. You have ${cfg.acceptMinutes} minutes to accept.`, { bookingId, offerId: offer.id });
    }
    return offer;
  }

  /** Hands the ride to the next free driver with the same kind of car, or gives up and tells everyone. */
  private async passOn(bookingId: string) {
    const b = await this.prisma.airportBooking.findUnique({ where: { id: bookingId }, include: { offers: true } });
    if (!b || !['REQUESTED'].includes(b.status)) return;
    if (b.offers.some(o => o.status === 'PENDING')) return;
    const tried = b.offers.map(o => o.driverId);
    const next = (await this.availableDrivers(b.startAt, { vehicleType: b.vehicleType, exclude: tried }))[0];
    if (next) { await this.makeOffer(bookingId, next.id); return; }
    // Nobody left. A rider who already paid gets everything back.
    await this.prisma.airportBooking.update({ where: { id: bookingId }, data: { status: 'NO_DRIVER' } });
    if (b.payState === 'PAID') await this.enqueueRefund(this.prisma, b.id, 'NO_DRIVER', b.paidAmount + b.payFee, b.payPhone);
    this.tell(b.customerId, 'airport:no-driver', 'No driver available', 'We could not find a driver for that time. Please try another time or driver.' + (b.payState === 'PAID' ? ' Your payment is being sent back.' : ''), { bookingId });
    await this.tellAdmins('airport:no-driver', 'Airport ride without a driver', `${b.pickupAddress} to ${b.dropoffAddress}, ${when(b.startAt)}`, { bookingId });
  }

  // ───────────────────────── rider ─────────────────────────

  async request(customerId: string, body: any) {
    const direction = body.direction === 'FROM_AIRPORT' ? 'FROM_AIRPORT' : body.direction === 'TO_AIRPORT' ? 'TO_AIRPORT' : null;
    if (!direction) throw new BadRequestException('INVALID_DIRECTION');
    const startAt = this.parseStart(body.startAt);
    const pickupAddress = clean(body.pickupAddress, 200);
    const dropoffAddress = clean(body.dropoffAddress, 200);
    if (!pickupAddress || !dropoffAddress) throw new BadRequestException('ADDRESS_REQUIRED');
    const passengers = Math.min(8, Math.max(1, Math.round(Number(body.passengers) || 1)));
    const bags = Math.min(12, Math.max(0, Math.round(Number(body.bags) || 0)));
    const driverId = clean(body.driverId, 60);
    const mine = await this.prisma.airportBooking.findFirst({
      where: { customerId, status: { in: ['REQUESTED', 'ACCEPTED', 'PAID'] }, startAt: { gte: new Date(startAt.getTime() - 3 * 3_600_000), lte: new Date(startAt.getTime() + 3 * 3_600_000) } },
    });
    if (mine) throw new BadRequestException('ALREADY_BOOKED_AROUND_THAT_TIME');
    const pool = await this.availableDrivers(startAt);
    const chosen = pool.find(d => d.id === driverId);
    if (!chosen) throw new BadRequestException('DRIVER_NOT_AVAILABLE');
    const cfg = await this.config();
    const num = (v: unknown) => (v === undefined || v === null || v === '' || isNaN(Number(v)) ? null : Number(v));
    const b = await this.prisma.airportBooking.create({
      data: {
        customerId, direction, pickupAddress, dropoffAddress, startAt, passengers, bags,
        pickupLat: num(body.pickupLat), pickupLng: num(body.pickupLng), dropoffLat: num(body.dropoffLat), dropoffLng: num(body.dropoffLng),
        flightNo: clean(body.flightNo, 12) || null, vehicleType: chosen.vehicleBodyType ?? null, price: cfg.price,
      },
    });
    await this.makeOffer(b.id, chosen.id);
    return this.myBooking(customerId, b.id);
  }

  async myBookings(customerId: string) {
    const rows = await this.prisma.airportBooking.findMany({ where: { customerId }, include: this.include, orderBy: { startAt: 'desc' }, take: 50 });
    return rows.map(r => this.shape(r));
  }

  async myBooking(customerId: string, id: string) {
    const b = await this.prisma.airportBooking.findFirst({ where: { id, customerId }, include: this.include });
    if (!b) throw new NotFoundException('BOOKING_NOT_FOUND');
    return this.shape(b);
  }

  async calendarFile(customerId: string, id: string) {
    const b = await this.prisma.airportBooking.findFirst({ where: { id, customerId }, include: { driver: { include: { user: true } } } });
    if (!b) throw new NotFoundException('BOOKING_NOT_FOUND');
    if (!['ACCEPTED', 'PAID'].includes(b.status)) throw new BadRequestException('NOT_CONFIRMED_YET');
    return { ics: buildIcs({ id: b.id, startAt: b.startAt, direction: b.direction, pickupAddress: b.pickupAddress, dropoffAddress: b.dropoffAddress, driverName: b.driver ? person(b.driver.user) : null, plate: b.driver?.plate }) };
  }

  async customerCancel(customerId: string, id: string) {
    const b = await this.prisma.airportBooking.findFirst({ where: { id, customerId } });
    if (!b) throw new NotFoundException('BOOKING_NOT_FOUND');
    if ((TERMINAL as readonly string[]).includes(b.status)) throw new BadRequestException('ALREADY_FINISHED');
    const cfg = await this.config();
    const driver = b.driverId ? await this.prisma.driver.findUnique({ where: { id: b.driverId }, select: { userId: true } }) : null;
    await this.prisma.$transaction(async (tx: any) => {
      const moved = await tx.airportBooking.updateMany({ where: { id, status: b.status }, data: { status: 'CANCELLED', cancelledBy: 'CUSTOMER' } });
      if (moved.count !== 1) throw new BadRequestException('BOOKING_CHANGED');
      await tx.airportOffer.updateMany({ where: { bookingId: id, status: { in: ['PENDING', 'ACCEPTED'] } }, data: { status: 'CANCELLED', respondedAt: new Date() } });
      if (b.payState === 'PAID') {
        const r = cancelRefund(b.price, b.startAt, new Date(), cfg.freeCancelHrs);
        await this.enqueueRefund(tx, id, 'CANCEL', r.refund, b.payPhone, true);
        if (r.toDriver > 0 && driver) await this.credit(tx, driver.userId, split(r.toDriver, cfg.commissionPct).driver, `AIRPORT_LATE_CANCEL:${id}`, 'Airport ride cancelled late');
      }
    });
    if (driver) this.tell(driver.userId, 'airport:cancelled', 'Airport ride cancelled', `The rider cancelled the ${when(b.startAt)} ride.`, { bookingId: id });
    return this.myBooking(customerId, id);
  }

  // ───────────────────────── payment (same mobile money flow as rentals) ─────────────────────────

  private async collectionFeeFor(total: number) {
    const q = await this.eversend.collectionFee(total);
    return Math.max(0, Math.ceil(q.totalToPay - 1e-9) - total);
  }

  async payQuote(customerId: string, id: string) {
    const b = await this.prisma.airportBooking.findFirst({ where: { id, customerId } });
    if (!b) throw new NotFoundException('BOOKING_NOT_FOUND');
    if (b.status !== 'ACCEPTED') throw new BadRequestException('BOOKING_NOT_WAITING_FOR_PAYMENT');
    // The wallet quote must never depend on the mobile money provider being reachable.
    let fee = 0;
    let momoUnavailable = false;
    try { fee = await this.collectionFeeFor(b.price); } catch { momoUnavailable = true; }
    const wallet = await walletQuote(this.prisma, await this.control.getConfig(), customerId, b.price);
    return { price: b.price, fee, total: b.price + fee, wallet, momoUnavailable };
  }

  async startPayment(customerId: string, id: string, body: { phone?: string; pinId?: string; pin?: string }) {
    const b = await this.prisma.airportBooking.findFirst({ where: { id, customerId } });
    if (!b) throw new NotFoundException('BOOKING_NOT_FOUND');
    if (b.status === 'PAID') return { status: 'paid' };
    if (b.status !== 'ACCEPTED') throw new BadRequestException('BOOKING_NOT_WAITING_FOR_PAYMENT');
    if (b.payBy && b.payBy < new Date()) throw new BadRequestException('PAYMENT_TIME_PASSED');
    if (b.payState === 'PENDING' && b.payRef) {
      const earlier = await this.confirmPayment(b);
      if (earlier === 'paid') return { status: 'paid' };
      if (earlier === 'pending' && Date.now() - b.updatedAt.getTime() < 10 * 60_000) return { status: 'pending', ref: b.payRef };
    }
    const phone = String(body.phone ?? '').trim();
    if (!/^\+?[0-9]{9,15}$/.test(phone)) throw new BadRequestException('INVALID_MOBILE_MONEY_NUMBER');
    let cashin: { ref: string };
    let fee = 0;
    try {
      fee = await this.collectionFeeFor(b.price);
      cashin = await this.eversend.cashin(phone, b.price, `ZANA-AIRPORT-${id}-${Date.now()}`, body.pinId && body.pin ? { pinId: body.pinId, pin: body.pin } : undefined);
    } catch (err) {
      if (!body.pin && this.eversend.isOtpRequired(err)) {
        const sent = await this.eversend.requestCollectionOtp(phone);
        return { otpRequired: true, pinId: sent.pinId, status: 'otp_required' };
      }
      throw err;
    }
    await this.prisma.airportBooking.update({ where: { id }, data: { payPhone: phone, payRef: cashin.ref, payState: 'PENDING', payFee: fee } });
    return { status: 'pending', ref: cashin.ref };
  }

  /** Emails the calendar invite (.ics) to the rider and to the driver. Called the moment a ride becomes confirmed. Never blocks or fails the payment. */
  private async sendInvites(bookingId: string) {
    try {
      if (!this.email) return;
      const b = await this.prisma.airportBooking.findUnique({ where: { id: bookingId }, include: { customer: true, driver: { include: { user: true } } } });
      if (!b || b.status !== 'PAID' || !b.driver) return;
      const driverName = person(b.driver.user);
      const riderName = person(b.customer);
      const to = b.direction === 'TO_AIRPORT';
      const ride = { id: b.id, startAt: b.startAt, direction: b.direction, pickupAddress: b.pickupAddress, dropoffAddress: b.dropoffAddress, driverName, plate: b.driver.plate, riderName };
      const rows = (extra: { label: string; value: string }[]) => [
        { label: 'When', value: when(b.startAt), strong: true },
        { label: 'From', value: b.pickupAddress },
        { label: 'To', value: b.dropoffAddress },
        ...(b.flightNo ? [{ label: 'Flight', value: b.flightNo }] : []),
        { label: 'People and bags', value: `${b.passengers} ${b.passengers === 1 ? 'passenger' : 'passengers'}, ${b.bags} ${b.bags === 1 ? 'bag' : 'bags'}` },
        ...extra,
      ];
      const file = (forDriver: boolean) => [{ filename: 'zana-airport-ride.ics', content: buildIcs({ ...ride, forDriver }), contentType: 'text/calendar; charset=utf-8; method=PUBLISH' }];
      if (b.customer.email) {
        await this.email.sendNotice(b.customer.email, `Your airport ride is booked: ${when(b.startAt)}`, {
          preheader: `Your driver ${driverName} will pick you up ${when(b.startAt)}.`, kicker: 'AIRPORT RIDE', title: 'Your airport ride is booked',
          paragraphs: [`Hello ${riderName || ''}, your payment is confirmed. The calendar invite is attached, open it to add the ride to your calendar. We remind you 24 hours, 6 hours, 2 hours and 30 minutes before.`.replace('Hello , ', 'Hello, ')],
          rows: rows([{ label: 'Driver', value: `${driverName}${b.driver.plate ? ' (' + b.driver.plate + ')' : ''}` }, { label: 'Paid', value: `${b.price.toLocaleString('en-US')} RWF` }]),
        }, file(false));
      }
      if (b.driver.user.email) {
        await this.email.sendNotice(b.driver.user.email, `Airport ${to ? 'pick-up' : 'drop-off'} confirmed: ${when(b.startAt)}`, {
          preheader: `${riderName} has paid. ${when(b.startAt)}.`, kicker: 'AIRPORT RIDE', title: 'Your airport ride is confirmed',
          paragraphs: ['The rider has paid. The calendar invite is attached, open it to add the ride to your calendar.'],
          rows: rows([{ label: 'Rider', value: riderName }, { label: 'You earn', value: `${split(b.price, (await this.config()).commissionPct).driver.toLocaleString('en-US')} RWF` }]),
        }, file(true));
      }
    } catch { /* an email problem must never undo a confirmed ride */ }
  }

  /** Pays the fixed price from the rider's Zana wallet. Instant. */
  async payWithWallet(customerId: string, id: string) {
    const b = await this.prisma.airportBooking.findFirst({ where: { id, customerId }, include: { driver: true } });
    if (!b) throw new NotFoundException('BOOKING_NOT_FOUND');
    if (b.status === 'PAID') return { status: 'paid' };
    if (b.status !== 'ACCEPTED') throw new BadRequestException('BOOKING_NOT_WAITING_FOR_PAYMENT');
    if (b.payBy && b.payBy < new Date()) throw new BadRequestException('PAYMENT_TIME_PASSED');
    if (b.payState === 'PENDING' && b.payRef) {
      const earlier = await this.confirmPayment(b);
      if (earlier === 'paid') return { status: 'paid' };
      if (earlier === 'pending' && Date.now() - b.updatedAt.getTime() < 10 * 60_000) throw new BadRequestException('PAYMENT_ALREADY_PENDING');
    }
    const claimed = await this.prisma.airportBooking.updateMany({
      where: { id, status: 'ACCEPTED', OR: [{ payState: null }, { payState: 'FAILED' }, { payState: 'PENDING' }] },
      data: { payState: 'PAID', payPhone: WALLET_PAYER, payRef: `WALLET-${id}`, payFee: 0, paidAmount: b.price },
    });
    if (claimed.count !== 1) throw new BadRequestException('BOOKING_CHANGED');
    try {
      await chargeWallet(this.prisma, await this.control.getConfig(), { userId: customerId, price: b.price, reference: `AIRPORT:${id}`, description: 'Airport ride' });
    } catch (e) {
      await this.prisma.airportBooking.updateMany({ where: { id, payRef: `WALLET-${id}` }, data: { payState: null, payPhone: null, payRef: null, paidAmount: 0 } });
      throw e;
    }
    await this.prisma.airportBooking.updateMany({ where: { id, status: 'ACCEPTED' }, data: { status: 'PAID', paidAt: new Date() } });
    if (b.driver) this.tell(b.driver.userId, 'airport:paid', 'Ride confirmed', `The rider paid. Your airport ride on ${when(b.startAt)} is confirmed.`, { bookingId: id });
    this.tell(customerId, 'airport:confirmed', 'Ride confirmed', `Your airport ride on ${when(b.startAt)} is booked.`, { bookingId: id });
    void this.sendInvites(id);
    return { status: 'paid' };
  }

  async paymentStatus(customerId: string, id: string) {
    const b = await this.prisma.airportBooking.findFirst({ where: { id, customerId } });
    if (!b) throw new NotFoundException('BOOKING_NOT_FOUND');
    if (b.payState === 'PENDING' && b.payRef) return { status: await this.confirmPayment(b) };
    if (b.payState === 'PAID') return { status: 'paid' };
    return { status: b.payState === 'FAILED' ? 'failed' : 'none' };
  }

  private async confirmPayment(b: any): Promise<'paid' | 'failed' | 'pending'> {
    const remote = await this.eversend.getTransaction(b.payRef);
    const st = String(remote.status ?? '').toLowerCase();
    if (st === 'pending') return 'pending';
    if (['failed', 'cancelled', 'canceled'].includes(st)) {
      await this.prisma.airportBooking.updateMany({ where: { id: b.id, payRef: b.payRef, payState: 'PENDING' }, data: { payState: 'FAILED' } });
      return 'failed';
    }
    const claimed = await this.prisma.airportBooking.updateMany({ where: { id: b.id, payRef: b.payRef, payState: 'PENDING' }, data: { payState: 'PAID', paidAmount: b.price } });
    if (claimed.count !== 1) return 'paid';
    const moved = await this.prisma.airportBooking.updateMany({ where: { id: b.id, status: 'ACCEPTED' }, data: { status: 'PAID', paidAt: new Date() } });
    if (moved.count === 1) {
      const full = await this.prisma.airportBooking.findUnique({ where: { id: b.id }, include: { driver: true } });
      if (full?.driver) this.tell(full.driver.userId, 'airport:paid', 'Ride confirmed', `The rider paid. Your airport ride on ${when(full.startAt)} is confirmed.`, { bookingId: b.id });
      this.tell(b.customerId, 'airport:confirmed', 'Ride confirmed', `Your airport ride on ${when(b.startAt)} is booked.`, { bookingId: b.id });
      void this.sendInvites(b.id);
      return 'paid';
    }
    // Paid after the request was cancelled or timed out: give it all back.
    await this.enqueueRefund(this.prisma, b.id, 'LATE_PAYMENT', b.price + (b.payFee ?? 0), b.payPhone);
    return 'paid';
  }

  // ───────────────────────── driver ─────────────────────────

  async driverHome(userId: string) {
    const d = await this.myDriver(userId);
    const now = new Date();
    const [offers, upcoming] = await Promise.all([
      this.prisma.airportOffer.findMany({
        where: { driverId: d.id, status: 'PENDING', expiresAt: { gt: now } },
        include: { booking: { include: { customer: true } } }, orderBy: { expiresAt: 'asc' },
      }),
      this.prisma.airportBooking.findMany({
        where: { driverId: d.id, status: { in: ['ACCEPTED', 'PAID'] }, startAt: { gte: new Date(now.getTime() - 4 * 3_600_000) } },
        include: { customer: true }, orderBy: { startAt: 'asc' }, take: 30,
      }),
    ]);
    const cfg = await this.config();
    const earn = (price: number) => split(price, cfg.commissionPct).driver;
    return {
      open: d.airportOpen,
      offers: offers.map(o => ({
        offerId: o.id, bookingId: o.bookingId, expiresAt: o.expiresAt, direction: o.booking.direction,
        startAt: o.booking.startAt, pickupAddress: o.booking.pickupAddress, dropoffAddress: o.booking.dropoffAddress,
        passengers: o.booking.passengers, bags: o.booking.bags, earn: earn(o.booking.price),
      })),
      appointments: upcoming.map(b => ({
        bookingId: b.id, status: b.status, direction: b.direction, startAt: b.startAt, pickupAddress: b.pickupAddress, dropoffAddress: b.dropoffAddress,
        passengers: b.passengers, bags: b.bags, flightNo: b.flightNo, earn: earn(b.price), stillOnAt: b.stillOnAt,
        rider: { name: person(b.customer), phone: b.status === 'PAID' ? b.customer.phone : null },
      })),
    };
  }

  async setOpen(userId: string, open: boolean) {
    const d = await this.myDriver(userId);
    await this.prisma.driver.update({ where: { id: d.id }, data: { airportOpen: !!open } });
    return { open: !!open };
  }

  async accept(userId: string, offerId: string) {
    const d = await this.myDriver(userId);
    const o = await this.prisma.airportOffer.findFirst({ where: { id: offerId, driverId: d.id }, include: { booking: true } });
    if (!o) throw new NotFoundException('OFFER_NOT_FOUND');
    if (o.status !== 'PENDING' || o.expiresAt < new Date()) throw new BadRequestException('OFFER_NO_LONGER_OPEN');
    if (o.booking.status !== 'REQUESTED') throw new BadRequestException('RIDE_NO_LONGER_OPEN');
    const mine = await this.prisma.airportBooking.findMany({ where: { driverId: d.id, status: { in: ['ACCEPTED', 'PAID'] } }, select: { startAt: true } });
    if (mine.some(m => clashes(m.startAt, o.booking.startAt))) throw new BadRequestException('YOU_ARE_BUSY_THEN');
    const cfg = await this.config();
    const now = new Date();
    const paid = o.booking.payState === 'PAID';
    const payBy = new Date(Math.min(now.getTime() + cfg.payMinutes * 60_000, o.booking.startAt.getTime() - 15 * 60_000));
    await this.prisma.$transaction(async (tx: any) => {
      const claimed = await tx.airportOffer.updateMany({ where: { id: offerId, status: 'PENDING', expiresAt: { gt: now } }, data: { status: 'ACCEPTED', respondedAt: now } });
      if (claimed.count !== 1) throw new BadRequestException('OFFER_NO_LONGER_OPEN');
      const moved = await tx.airportBooking.updateMany({
        where: { id: o.bookingId, status: 'REQUESTED' },
        data: { driverId: d.id, status: paid ? 'PAID' : 'ACCEPTED', acceptedAt: now, payBy: paid ? null : payBy },
      });
      if (moved.count !== 1) throw new BadRequestException('RIDE_NO_LONGER_OPEN');
    });
    const name = person((await this.prisma.user.findUnique({ where: { id: userId } })) as any);
    this.tell(o.booking.customerId, 'airport:accepted', 'Your driver said yes', paid ? `${name} will pick you up ${when(o.booking.startAt)}.` : `${name} accepted. Please pay within ${cfg.payMinutes} minutes to confirm your ride.`, { bookingId: o.bookingId });
    if (paid) void this.sendInvites(o.bookingId);
    return this.driverHome(userId);
  }

  async decline(userId: string, offerId: string) {
    const d = await this.myDriver(userId);
    const o = await this.prisma.airportOffer.findFirst({ where: { id: offerId, driverId: d.id } });
    if (!o) throw new NotFoundException('OFFER_NOT_FOUND');
    const claimed = await this.prisma.airportOffer.updateMany({ where: { id: offerId, status: 'PENDING' }, data: { status: 'DECLINED', respondedAt: new Date() } });
    if (claimed.count === 1) await this.passOn(o.bookingId);
    return this.driverHome(userId);
  }

  /** The driver cannot do a ride they accepted. It goes to the next driver; a paid ride stays paid. */
  async driverCancel(userId: string, bookingId: string) {
    const d = await this.myDriver(userId);
    const b = await this.prisma.airportBooking.findFirst({ where: { id: bookingId, driverId: d.id, status: { in: ['ACCEPTED', 'PAID'] } } });
    if (!b) throw new NotFoundException('BOOKING_NOT_FOUND');
    await this.prisma.$transaction(async (tx: any) => {
      await tx.airportOffer.updateMany({ where: { bookingId, driverId: d.id, status: 'ACCEPTED' }, data: { status: 'CANCELLED', respondedAt: new Date() } });
      await tx.airportBooking.update({ where: { id: bookingId }, data: { status: 'REQUESTED', driverId: null, acceptedAt: null, payBy: null, stillOnAt: null } });
      await tx.driver.update({ where: { id: d.id }, data: { airportMissed: { increment: 1 } } });
    });
    this.tell(b.customerId, 'airport:driver-cancelled', 'Your driver cannot make it', 'We are finding you another driver now.', { bookingId });
    await this.passOn(bookingId);
    return this.driverHome(userId);
  }

  async stillOn(userId: string, bookingId: string) {
    const d = await this.myDriver(userId);
    const r = await this.prisma.airportBooking.updateMany({ where: { id: bookingId, driverId: d.id, status: { in: ['ACCEPTED', 'PAID'] } }, data: { stillOnAt: new Date() } });
    if (r.count !== 1) throw new NotFoundException('BOOKING_NOT_FOUND');
    return this.driverHome(userId);
  }

  /** The driver finishes the ride: Zana pays them their share. */
  async complete(userId: string, bookingId: string) {
    const d = await this.myDriver(userId);
    const b = await this.prisma.airportBooking.findFirst({ where: { id: bookingId, driverId: d.id, status: 'PAID' } });
    if (!b) throw new NotFoundException('BOOKING_NOT_FOUND');
    if (b.startAt.getTime() - Date.now() > AIRPORT.BLOCK_BEFORE_MIN * 60_000) throw new BadRequestException('TOO_EARLY_TO_COMPLETE');
    const cfg = await this.config();
    const s = split(b.price, cfg.commissionPct);
    await this.prisma.$transaction(async (tx: any) => {
      const moved = await tx.airportBooking.updateMany({ where: { id: bookingId, status: 'PAID' }, data: { status: 'COMPLETED' } });
      if (moved.count !== 1) return;
      await this.credit(tx, userId, s.driver, `AIRPORT_PAYOUT:${bookingId}`, 'Airport ride');
      await tx.driver.update({ where: { id: d.id }, data: { totalTrips: { increment: 1 } } });
    });
    this.tell(b.customerId, 'airport:completed', 'Ride complete', 'Thank you for riding with Zana.', { bookingId });
    return this.driverHome(userId);
  }

  // ───────────────────────── jobs ─────────────────────────

  /** Every minute: drivers who did not answer lose the ride, unpaid acceptances lapse, reminders go out. */
  async sweep(now = new Date()) {
    const lapsed = await this.prisma.airportOffer.findMany({ where: { status: 'PENDING', expiresAt: { lt: now } }, take: 50 });
    for (const o of lapsed) {
      const claimed = await this.prisma.airportOffer.updateMany({ where: { id: o.id, status: 'PENDING' }, data: { status: 'EXPIRED', respondedAt: now } });
      if (claimed.count !== 1) continue;
      const d = await this.prisma.driver.update({ where: { id: o.driverId }, data: { airportMissed: { increment: 1 } }, select: { userId: true } });
      this.tell(d.userId, 'airport:offer-expired', 'Airport ride passed on', 'You did not answer in time, so we offered the ride to another driver.', { bookingId: o.bookingId });
      await this.passOn(o.bookingId);
    }
    const unpaid = await this.prisma.airportBooking.findMany({
      where: { status: 'ACCEPTED', payBy: { lt: now }, OR: [{ payState: null }, { payState: { not: 'PENDING' } }, { updatedAt: { lt: new Date(now.getTime() - 10 * 60_000) } }] }, take: 50,
    });
    for (const b of unpaid) {
      const moved = await this.prisma.airportBooking.updateMany({ where: { id: b.id, status: 'ACCEPTED' }, data: { status: 'EXPIRED' } });
      if (moved.count !== 1) continue;
      await this.prisma.airportOffer.updateMany({ where: { bookingId: b.id, status: 'ACCEPTED' }, data: { status: 'CANCELLED' } });
      this.tell(b.customerId, 'airport:expired', 'Ride not confirmed', 'The payment time passed, so the ride was released. You can book again anytime.', { bookingId: b.id });
      const dr = b.driverId ? await this.prisma.driver.findUnique({ where: { id: b.driverId }, select: { userId: true } }) : null;
      if (dr) this.tell(dr.userId, 'airport:released', 'Ride released', 'The rider did not pay in time, so the time is free again.', { bookingId: b.id });
    }
    const pendingPay = await this.prisma.airportBooking.findMany({ where: { payState: 'PENDING', payRef: { not: null }, updatedAt: { lt: new Date(now.getTime() - 20_000), gt: new Date(now.getTime() - 3 * 86_400_000) } }, take: 20 });
    for (const b of pendingPay) { try { await this.confirmPayment(b); } catch { /* next minute */ } }

    const soon = await this.prisma.airportBooking.findMany({
      where: { status: 'PAID', startAt: { gt: now, lt: new Date(now.getTime() + 25 * 3_600_000) } }, include: { driver: true }, take: 100,
    });
    let reminders = 0;
    for (const b of soon) {
      const due = dueReminder(b.startAt, now, b.remindersSent);
      if (!due) continue;
      const claimed = await this.prisma.airportBooking.updateMany({ where: { id: b.id, remindersSent: b.remindersSent }, data: { remindersSent: [...new Set([...b.remindersSent.split(',').filter(Boolean), ...due.mark])].join(',') } });
      if (claimed.count !== 1) continue;
      reminders++;
      const place = b.direction === 'TO_AIRPORT' ? b.pickupAddress : 'the airport';
      const r = reminderText(due.send, 'rider', when(b.startAt), place);
      this.tell(b.customerId, 'airport:reminder', r.title, r.body, { bookingId: b.id });
      if (b.driver) { const dr = reminderText(due.send, 'driver', when(b.startAt), place); this.tell(b.driver.userId, 'airport:reminder', dr.title, dr.body, { bookingId: b.id }); }
    }
    return { offers: lapsed.length, unpaid: unpaid.length, reminders };
  }

  // ───────────────────────── admin ─────────────────────────

  /** Everything waiting on a driver right now, most urgent first, with the phone number to call. */
  async adminWaiting(now = new Date()) {
    const offers = await this.prisma.airportOffer.findMany({
      where: { status: 'PENDING' }, orderBy: { expiresAt: 'asc' }, take: 100,
      include: { booking: { include: { customer: true, offers: true } } },
    });
    const drivers = await this.prisma.driver.findMany({ where: { id: { in: offers.map(o => o.driverId) } }, include: { user: true } });
    const byId = new Map(drivers.map(d => [d.id, d]));
    return offers.filter(o => o.booking.status === 'REQUESTED').map(o => {
      const d = byId.get(o.driverId);
      const secondsLeft = Math.max(0, Math.round((o.expiresAt.getTime() - now.getTime()) / 1000));
      return {
        offerId: o.id, bookingId: o.bookingId, direction: o.booking.direction,
        pickupAddress: o.booking.pickupAddress, dropoffAddress: o.booking.dropoffAddress, startAt: o.booking.startAt,
        rider: person(o.booking.customer), attempt: o.booking.offers.length,
        driver: d ? { id: d.id, name: person(d.user), phone: d.user.phone } : null,
        expiresAt: o.expiresAt, secondsLeft, urgent: secondsLeft <= 300,
        script: `Hello ${d?.user.firstName ?? ''}, this is Zana. You have an airport pickup on ${when(o.booking.startAt)}. Please accept the ride in your app, or cancel it if you are not available.`,
      };
    });
  }

  async adminBookings(status?: string) {
    const rows = await this.prisma.airportBooking.findMany({ where: status ? { status } : {}, include: this.include, orderBy: { startAt: 'desc' }, take: 100 });
    return rows.map(r => this.shape(r));
  }

  async adminReassign(s: Staff, bookingId: string, driverId: string) {
    const b = await this.prisma.airportBooking.findUnique({ where: { id: bookingId } });
    if (!b || b.status !== 'REQUESTED') throw new BadRequestException('RIDE_NOT_WAITING_FOR_A_DRIVER');
    const pool = await this.availableDrivers(b.startAt);
    if (!pool.some(d => d.id === driverId)) throw new BadRequestException('DRIVER_NOT_AVAILABLE');
    await this.prisma.airportOffer.updateMany({ where: { bookingId, status: 'PENDING' }, data: { status: 'CANCELLED', respondedAt: new Date() } });
    await this.prisma.airportOffer.deleteMany({ where: { bookingId, driverId, status: { in: ['DECLINED', 'EXPIRED', 'CANCELLED'] } } });
    await this.makeOffer(bookingId, driverId);
    await this.audit(s, 'AIRPORT_REASSIGN', bookingId, { driverId });
    return { ok: true };
  }

  async adminDrivers() {
    const rows = await this.prisma.driver.findMany({
      where: { approvalStatus: 'APPROVED' as any, isBicycle: false }, include: { user: true, vehicles: { where: { status: 'APPROVED' }, take: 1 } },
      orderBy: [{ isAirportDriver: 'desc' }, { totalTrips: 'desc' }], take: 300,
    });
    return rows.map(d => ({
      id: d.id, name: person(d.user), phone: d.user.phone, car: [d.vehicleColor, d.vehicleMake, d.vehicleModel].filter(Boolean).join(' ') || d.vehicle,
      plate: d.plate, rating: d.rating, trips: d.totalTrips, isAirportDriver: d.isAirportDriver, airportOpen: d.airportOpen, missed: d.airportMissed,
      hasApprovedCar: d.vehicles.length > 0, driverMode: d.driverMode,
    }));
  }

  async setAirportDriver(s: Staff, driverId: string, enabled: boolean) {
    const d = await this.prisma.driver.findUnique({ where: { id: driverId }, include: { vehicles: { where: { status: 'APPROVED' }, take: 1 } } });
    if (!d) throw new NotFoundException('DRIVER_NOT_FOUND');
    if (enabled) {
      if ((d.approvalStatus as any) !== 'APPROVED' || !d.vehicles.length) throw new BadRequestException('DRIVER_NEEDS_AN_APPROVED_CAR');
      if (d.isBicycle) throw new BadRequestException('BICYCLE_COURIERS_CANNOT_TAKE_AIRPORT_RIDES');
      // Airport drivers take rides and appointments, never deliveries.
      await this.prisma.driver.update({ where: { id: driverId }, data: { isAirportDriver: true, airportOpen: true, driverMode: 'RIDES' as any } });
    } else {
      const upcoming = await this.prisma.airportBooking.count({ where: { driverId, status: { in: ['ACCEPTED', 'PAID'] }, startAt: { gt: new Date() } } });
      if (upcoming) throw new BadRequestException('HAS_UPCOMING_AIRPORT_RIDES');
      await this.prisma.airportOffer.updateMany({ where: { driverId, status: 'PENDING' }, data: { status: 'CANCELLED', respondedAt: new Date() } });
      await this.prisma.driver.update({ where: { id: driverId }, data: { isAirportDriver: false } });
    }
    await this.audit(s, enabled ? 'AIRPORT_DRIVER_ON' : 'AIRPORT_DRIVER_OFF', driverId, {});
    return { id: driverId, isAirportDriver: enabled };
  }

  async updateConfig(s: Staff, b: any) {
    const data: any = {};
    const num = (v: unknown, min: number, max: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : undefined; };
    const price = num(b.price, 1000, 500000); if (price !== undefined) data.price = price;
    const am = num(b.acceptMinutes, 5, 120); if (am !== undefined) data.acceptMinutes = am;
    const pm = num(b.payMinutes, 10, 360); if (pm !== undefined) data.payMinutes = pm;
    const cp = num(b.commissionPct, 0, 50); if (cp !== undefined) data.commissionPct = cp;
    const fc = num(b.freeCancelHrs, 0, 168); if (fc !== undefined) data.freeCancelHrs = fc;
    await this.config();
    const out = await this.prisma.airportConfig.update({ where: { id: 'default' }, data });
    await this.audit(s, 'AIRPORT_CONFIG', 'default', data);
    return out;
  }

  async logCall(s: Staff, kind: string, id: string) {
    await this.audit(s, 'WAITING_CALL_MADE', id, { kind });
    return { ok: true };
  }

  private async audit(s: Staff, action: string, entityId: string, after: any) {
    await this.prisma.auditLog.create({ data: { actorId: s.userId, action, entityType: 'AirportRide', entityId, afterJson: JSON.stringify(after) } }).catch(() => {});
  }
}
