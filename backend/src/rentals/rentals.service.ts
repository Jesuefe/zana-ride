import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ZanaGateway } from '../gateway/zana.gateway';
import { PushService } from '../push/push.service';
import { StorageService } from '../deliveries/storage.service';
import { EmailService } from '../email/email.service';
import { BLOCKING_STATUSES, RENTAL, cancelSettlement, parseRange, quote, resolveSplit } from './rentals.util';

const clean = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const int = (v: unknown) => Math.round(Number(v));
const person = (u?: { firstName: string | null; lastName: string | null } | null) =>
  [u?.firstName, u?.lastName].filter(Boolean).join(' ') || 'Customer';
type Staff = { userId: string; admin: boolean; accessRole: string };

@Injectable()
export class RentalsService {
  constructor(
    private prisma: PrismaService,
    private gateway: ZanaGateway,
    private storage: StorageService,
    @Optional() private push?: PushService,
    @Optional() private email?: EmailService,
  ) {}

  // ───────────────────────── helpers ─────────────────────────

  private tell(userId: string | null | undefined, event: string, title: string, body: string, data: Record<string, any> = {}) {
    if (!userId) return;
    try { this.gateway.sendToUser(userId, event, { title, body, ...data }); } catch { /* the app will see it on its next refresh */ }
    this.push?.sendToUser(userId, { title, body }, { type: event, ...Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)])) }).catch(() => {});
    void this.mailUser(userId, event, title, body, data.bookingId);
  }

  // Same news by email, in the Zana layout, to whoever has an address on file. Best effort only.
  private async mailUser(userId: string, event: string, title: string, body: string, bookingId?: string) {
    if (!this.email) return;
    try {
      const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true, role: true, firstName: true } });
      if (!u?.email) return;
      const shop = u.role === 'MERCHANT', admin = u.role === 'ADMIN';
      const url = admin
        ? 'https://admin.zanaride.rw/dashboard/rentals'
        : shop
          ? `https://merchant.zanaride.rw/booking?id=${bookingId ?? ''}`
          : `https://app.zanaride.rw/rentals/booking?id=${bookingId ?? ''}`;
      const good = event === 'rental:accepted' || event === 'rental:refunded' || event === 'rental:car-review';
      await this.email.sendNotice(u.email, title, {
        preheader: body,
        kicker: 'Car rental',
        title,
        paragraphs: [u.firstName ? `Hi ${u.firstName},` : 'Hi,', body],
        button: { label: admin ? 'Open the dashboard' : 'Open in Zana', url },
        audience: admin ? 'ADMIN' : shop ? 'SHOP' : 'RIDER',
        hero: good && event === 'rental:accepted' ? 'car' : 'dark',
        tone: event === 'rental:dispute' ? 'warning' : 'normal',
        note: 'You are getting this because of a car rental on Zana.',
      });
    } catch { /* the push and in-app message already went out */ }
  }

  private async myRentalMerchant(userId: string) {
    const m = await this.prisma.merchant.findUnique({ where: { userId } });
    if (!m) throw new NotFoundException('MERCHANT_NOT_FOUND');
    if (m.merchantType !== 'CAR_RENTAL') throw new ForbiddenException('NOT_A_RENTAL_MERCHANT');
    return m;
  }

  private async lockCar(tx: any, carId: string) {
    await tx.$queryRaw`SELECT id FROM "RentalCar" WHERE id = ${carId} FOR UPDATE`;
  }

  /** True when another booking or a day the shop blocked already covers any of these hours. */
  private async clash(tx: any, carId: string, start: Date, end: Date, ignoreBookingId?: string) {
    const b = await tx.rentalBooking.findFirst({
      where: { carId, status: { in: [...BLOCKING_STATUSES] }, startAt: { lt: end }, endAt: { gt: start }, ...(ignoreBookingId ? { id: { not: ignoreBookingId } } : {}) },
      select: { id: true },
    });
    if (b) return true;
    const k = await tx.rentalBlock.findFirst({ where: { carId, startAt: { lt: end }, endAt: { gt: start } }, select: { id: true } });
    return !!k;
  }

  private async debit(tx: any, userId: string, amount: number, reference: string, description: string) {
    const w = await tx.wallet.upsert({ where: { userId }, create: { userId }, update: {} });
    const res = await tx.wallet.updateMany({ where: { id: w.id, balance: { gte: amount } }, data: { balance: { decrement: amount } } });
    if (res.count !== 1) {
      const fresh = await tx.wallet.findUnique({ where: { id: w.id } });
      throw new BadRequestException({ message: 'INSUFFICIENT_BALANCE', needed: Math.max(0, amount - (fresh?.balance ?? 0)), balance: fresh?.balance ?? 0 });
    }
    const after = await tx.wallet.findUnique({ where: { id: w.id } });
    await tx.walletTransaction.create({
      data: { walletId: w.id, amount: -amount, balanceBefore: after.balance + amount, balanceAfter: after.balance, reference, description, status: 'COMPLETED' },
    });
  }

  /** Credit once per reference: calling it twice for the same reference does nothing the second time. */
  private async credit(tx: any, userId: string, amount: number, reference: string, description: string) {
    if (!(amount > 0)) return;
    const w = await tx.wallet.upsert({ where: { userId }, create: { userId }, update: {} });
    if (await tx.walletTransaction.findFirst({ where: { walletId: w.id, reference } })) return;
    const after = await tx.wallet.update({ where: { id: w.id }, data: { balance: { increment: amount } } });
    await tx.walletTransaction.create({
      data: { walletId: w.id, amount, balanceBefore: after.balance - amount, balanceAfter: after.balance, reference, description, status: 'COMPLETED' },
    });
  }

  /** Zana's share of the rental price, taken from the shop's wallet balance (never below zero). */
  private async collectCommission(tx: any, booking: { id: string; merchantId: string; commissionAmount: number }) {
    if (!(booking.commissionAmount > 0)) return 0;
    const m = await tx.merchant.findUnique({ where: { id: booking.merchantId }, select: { userId: true } });
    if (!m) return 0;
    const w = await tx.wallet.upsert({ where: { userId: m.userId }, create: { userId: m.userId }, update: {} });
    const reference = `RENTAL_COMMISSION:${booking.id}`;
    if (await tx.walletTransaction.findFirst({ where: { walletId: w.id, reference } })) return 0;
    const take = Math.min(booking.commissionAmount, Math.max(0, w.balance));
    if (take > 0) {
      const res = await tx.wallet.updateMany({ where: { id: w.id, balance: { gte: take } }, data: { balance: { decrement: take } } });
      if (res.count !== 1) return 0;
      const after = await tx.wallet.findUnique({ where: { id: w.id } });
      await tx.walletTransaction.create({
        data: { walletId: w.id, amount: -take, balanceBefore: after.balance + take, balanceAfter: after.balance, reference, description: 'Zana rental commission', status: 'COMPLETED' },
      });
    }
    return take;
  }

  private shape(b: any) {
    return {
      id: b.id, status: b.status, startAt: b.startAt, endAt: b.endAt, days: b.days, withDriver: b.withDriver,
      pricePerDay: b.pricePerDay, driverPerDay: b.driverPerDay, rentalPrice: b.rentalPrice,
      depositPct: b.depositPct, depositAmount: b.depositAmount, depositRefunded: b.depositRefunded, depositToShop: b.depositToShop,
      answerBy: b.answerBy, payBy: b.payBy, acceptedAt: b.acceptedAt, depositPaidAt: b.depositPaidAt, pickedUpAt: b.pickedUpAt,
      returnedAt: b.returnedAt, completedAt: b.completedAt, fuelLevel: b.fuelLevel, kmAtReturn: b.kmAtReturn,
      damageNote: b.damageNote, resolutionNote: b.resolutionNote, declineReason: b.declineReason, customerNote: b.customerNote, createdAt: b.createdAt,
      commissionAmount: b.commissionAmount, commissionCollected: b.commissionCollected,
      car: b.car ? this.carCard(b.car) : undefined,
      shop: b.merchant ? { id: b.merchant.id, name: b.merchant.businessName, address: b.merchant.businessAddress ?? null } : undefined,
      customer: b.customer ? { id: b.customer.id, name: person(b.customer), phone: b.customer.phone } : undefined,
    };
  }

  private carCard(c: any) {
    return {
      id: c.id, make: c.make, model: c.model, bodyType: c.bodyType, color: c.color, plate: c.plate, seats: c.seats, gearbox: c.gearbox, fuel: c.fuel,
      pricePerDay: c.pricePerDay, driverPerDay: c.driverPerDay, selfDrive: c.selfDrive, pickupArea: c.pickupArea, imageUrl: c.imageUrl,
      photoUrls: c.photoUrls ?? [], status: c.status, approval: c.approval,
      shop: c.merchant ? { id: c.merchant.id, name: c.merchant.businessName } : undefined,
    };
  }

  // ───────────────────────── customer ─────────────────────────

  async browse(q: { from?: string; to?: string; bodyType?: string }) {
    const range = q.from && q.to ? parseRange(q.from, q.to) : null;
    if (q.from && q.to && !range) throw new BadRequestException('INVALID_DATES');
    const cars = await this.prisma.rentalCar.findMany({
      where: {
        approval: 'APPROVED', status: 'ACTIVE',
        merchant: { merchantType: 'CAR_RENTAL', status: 'APPROVED' },
        ...(q.bodyType ? { bodyType: clean(q.bodyType, 30).toLowerCase() } : {}),
        ...(range ? {
          bookings: { none: { status: { in: [...BLOCKING_STATUSES] }, startAt: { lt: range.end }, endAt: { gt: range.start } } },
          blocks: { none: { startAt: { lt: range.end }, endAt: { gt: range.start } } },
        } : {}),
      },
      include: { merchant: { select: { id: true, businessName: true } } },
      orderBy: { pricePerDay: 'asc' },
      take: 100,
    });
    return cars.map((c: any) => ({ ...this.carCard(c), ...(range ? { quote: quote(c, range.start, range.end, false) } : {}) }));
  }

  async carDetail(id: string, q: { from?: string; to?: string }) {
    const car = await this.prisma.rentalCar.findFirst({
      where: { id, approval: 'APPROVED', merchant: { merchantType: 'CAR_RENTAL', status: 'APPROVED' } },
      include: { merchant: { select: { id: true, businessName: true, businessAddress: true } } },
    });
    if (!car) throw new NotFoundException('CAR_NOT_FOUND');
    const range = q.from && q.to ? parseRange(q.from, q.to) : null;
    return {
      ...this.carCard(car),
      depositPct: RENTAL.DEPOSIT_PCT,
      shopAddress: (car as any).merchant.businessAddress ?? null,
      ...(range ? { quote: quote(car as any, range.start, range.end, false), quoteWithDriver: (car as any).driverPerDay != null ? quote(car as any, range.start, range.end, true) : null } : {}),
    };
  }

  async request(customerId: string, body: { carId?: string; startAt?: string; endAt?: string; withDriver?: boolean; note?: string }) {
    const range = parseRange(body.startAt, body.endAt);
    if (!range) throw new BadRequestException('INVALID_DATES');
    const carId = clean(body.carId, 64);
    const withDriver = body.withDriver === true;
    const open = await this.prisma.rentalBooking.count({ where: { customerId, status: 'REQUESTED' } });
    if (open >= RENTAL.MAX_OPEN_REQUESTS) throw new BadRequestException('TOO_MANY_OPEN_REQUESTS');

    const created = await this.prisma.$transaction(async (tx: any) => {
      await this.lockCar(tx, carId);
      const car = await tx.rentalCar.findUnique({ where: { id: carId }, include: { merchant: true } });
      if (!car || car.approval !== 'APPROVED' || car.status !== 'ACTIVE' || car.merchant.merchantType !== 'CAR_RENTAL' || car.merchant.status !== 'APPROVED') {
        throw new NotFoundException('CAR_NOT_AVAILABLE');
      }
      if (car.merchant.userId === customerId) throw new BadRequestException('CANNOT_RENT_YOUR_OWN_CAR');
      if (withDriver && car.driverPerDay == null) throw new BadRequestException('DRIVER_NOT_OFFERED');
      if (!withDriver && !car.selfDrive) throw new BadRequestException('DRIVER_REQUIRED');
      if (await this.clash(tx, carId, range.start, range.end)) throw new BadRequestException('DATES_NOT_AVAILABLE');
      const qt = quote(car, range.start, range.end, withDriver);
      return tx.rentalBooking.create({
        data: {
          carId, merchantId: car.merchantId, customerId,
          startAt: range.start, endAt: range.end, days: qt.days, withDriver,
          pricePerDay: car.pricePerDay, driverPerDay: qt.driverPerDay, rentalPrice: qt.rentalPrice,
          depositPct: RENTAL.DEPOSIT_PCT, depositAmount: qt.depositAmount,
          commissionPct: RENTAL.COMMISSION_PCT, commissionAmount: qt.commissionAmount,
          answerBy: new Date(Date.now() + RENTAL.ANSWER_MINUTES * 60_000),
          customerNote: clean(body.note, 300) || null,
        },
        include: { car: { include: { merchant: true } }, merchant: true },
      });
    });
    this.tell(created.merchant.userId, 'rental:new', 'New rental request', `${created.car.make} ${created.car.model} · ${created.rentalPrice.toLocaleString()} RWF`, { bookingId: created.id });
    return this.shape(created);
  }

  async myBookings(customerId: string) {
    const rows = await this.prisma.rentalBooking.findMany({
      where: { customerId }, orderBy: { createdAt: 'desc' }, take: 50,
      include: { car: { include: { merchant: { select: { id: true, businessName: true } } } }, merchant: { select: { id: true, businessName: true, businessAddress: true } } },
    });
    return rows.map((b: any) => this.shape(b));
  }

  async myBooking(customerId: string, id: string) {
    const b = await this.prisma.rentalBooking.findFirst({
      where: { id, customerId },
      include: { car: { include: { merchant: { select: { id: true, businessName: true } } } }, merchant: { select: { id: true, businessName: true, businessAddress: true } } },
    });
    if (!b) throw new NotFoundException('BOOKING_NOT_FOUND');
    return this.shape(b);
  }

  async payDeposit(customerId: string, id: string) {
    const out = await this.prisma.$transaction(async (tx: any) => {
      const b = await tx.rentalBooking.findFirst({ where: { id, customerId }, include: { merchant: true, car: true } });
      if (!b) throw new NotFoundException('BOOKING_NOT_FOUND');
      if (b.status === 'DEPOSIT_PAID') return b; // already paid: do not charge twice
      if (b.status !== 'ACCEPTED') throw new BadRequestException('BOOKING_NOT_WAITING_FOR_DEPOSIT');
      if (b.payBy && b.payBy < new Date()) throw new BadRequestException('PAYMENT_TIME_PASSED');
      // Move the status first: only one caller can win this, so the wallet is charged once.
      const moved = await tx.rentalBooking.updateMany({ where: { id, status: 'ACCEPTED' }, data: { status: 'DEPOSIT_PAID', depositPaidAt: new Date() } });
      if (moved.count !== 1) throw new BadRequestException('BOOKING_NOT_WAITING_FOR_DEPOSIT');
      await this.debit(tx, customerId, b.depositAmount, `RENTAL_DEPOSIT:${id}`, `Security deposit — ${b.car.make} ${b.car.model}`);
      return { ...b, status: 'DEPOSIT_PAID' };
    });
    this.tell(out.merchant.userId, 'rental:paid', 'Deposit paid', `${out.car.make} ${out.car.model} is locked in for the customer`, { bookingId: id });
    return this.myBooking(customerId, id);
  }

  async customerCancel(customerId: string, id: string) {
    const out = await this.prisma.$transaction(async (tx: any) => {
      const b = await tx.rentalBooking.findFirst({ where: { id, customerId }, include: { merchant: true, car: true } });
      if (!b) throw new NotFoundException('BOOKING_NOT_FOUND');
      if (b.status === 'REQUESTED' || b.status === 'ACCEPTED') {
        const r = await tx.rentalBooking.updateMany({ where: { id, status: b.status }, data: { status: 'CANCELLED', cancelledBy: 'CUSTOMER' } });
        if (r.count !== 1) throw new BadRequestException('BOOKING_CHANGED');
        return { b, refund: 0, toShop: 0 };
      }
      if (b.status !== 'DEPOSIT_PAID') throw new BadRequestException('CANNOT_CANCEL_NOW');
      const r = await tx.rentalBooking.updateMany({ where: { id, status: 'DEPOSIT_PAID' }, data: { status: 'CANCELLED', cancelledBy: 'CUSTOMER' } });
      if (r.count !== 1) throw new BadRequestException('BOOKING_CHANGED');
      const s = cancelSettlement({ depositAmount: b.depositAmount, pricePerDay: b.pricePerDay, startAt: b.startAt });
      await this.credit(tx, customerId, s.refund, `RENTAL_DEPOSIT_REFUND:${id}`, 'Security deposit refunded — rental cancelled');
      await this.credit(tx, b.merchant.userId, s.toShop, `RENTAL_LATE_CANCEL:${id}`, 'Late cancellation — one day of rent');
      await tx.rentalBooking.update({ where: { id }, data: { depositRefunded: s.refund, depositToShop: s.toShop } });
      return { b, ...s };
    });
    this.tell(out.b.merchant.userId, 'rental:cancelled', 'Rental cancelled', `${out.b.car.make} ${out.b.car.model} is free again`, { bookingId: id });
    return { ...(await this.myBooking(customerId, id)), refund: out.refund };
  }

  // ───────────────────────── shop ─────────────────────────

  async shopSummary(userId: string) {
    const m = await this.myRentalMerchant(userId);
    const now = new Date();
    const dayStart = new Date(now); dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(dayStart.getTime() + 86_400_000);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const [out, today, requests, done, cars] = await Promise.all([
      this.prisma.rentalBooking.count({ where: { merchantId: m.id, status: 'ACTIVE' } }),
      this.prisma.rentalBooking.count({ where: { merchantId: m.id, status: 'DEPOSIT_PAID', startAt: { gte: dayStart, lt: dayEnd } } }),
      this.prisma.rentalBooking.findMany({
        where: { merchantId: m.id, status: 'REQUESTED', answerBy: { gt: now } }, orderBy: { answerBy: 'asc' }, take: 20,
        include: { car: true, customer: { select: { id: true, firstName: true, lastName: true, phone: true } } },
      }),
      this.prisma.rentalBooking.findMany({ where: { merchantId: m.id, status: 'COMPLETED', completedAt: { gte: monthStart } }, select: { rentalPrice: true, commissionAmount: true } }),
      this.prisma.rentalCar.count({ where: { merchantId: m.id } }),
    ]);
    return {
      shop: { id: m.id, name: m.businessName, status: m.status },
      carsOut: out, pickupsToday: today, cars,
      newRequests: requests.length,
      requests: requests.map((b: any) => this.shape(b)),
      earnedThisMonth: done.reduce((n: number, b: any) => n + b.rentalPrice - b.commissionAmount, 0),
      rules: { depositPct: RENTAL.DEPOSIT_PCT, commissionPct: RENTAL.COMMISSION_PCT, answerMinutes: RENTAL.ANSWER_MINUTES },
    };
  }

  async shopCars(userId: string) {
    const m = await this.myRentalMerchant(userId);
    const cars = await this.prisma.rentalCar.findMany({ where: { merchantId: m.id }, orderBy: { createdAt: 'asc' } });
    return cars.map((c: any) => ({ ...this.carCard(c), rejectReason: c.rejectReason, hasPapers: !!c.papersRef }));
  }

  async addCar(userId: string, b: any) {
    const m = await this.myRentalMerchant(userId);
    const make = clean(b.make, 40), model = clean(b.model, 60), plate = clean(b.plate, 12).toUpperCase().replace(/\s+/g, ' ');
    const price = int(b.pricePerDay);
    if (!make || !model || !plate) throw new BadRequestException('MAKE_MODEL_AND_PLATE_REQUIRED');
    if (!(price >= 5_000 && price <= 2_000_000)) throw new BadRequestException('INVALID_PRICE');
    const driver = b.driverPerDay == null || b.driverPerDay === '' ? null : int(b.driverPerDay);
    if (driver != null && !(driver >= 0 && driver <= 500_000)) throw new BadRequestException('INVALID_DRIVER_PRICE');
    const selfDrive = b.selfDrive !== false;
    if (!selfDrive && driver == null) throw new BadRequestException('OFFER_SELF_DRIVE_OR_A_DRIVER');
    try {
      const car = await this.prisma.rentalCar.create({
        data: {
          merchantId: m.id, catalogueId: clean(b.catalogueId, 60) || null, make, model,
          bodyType: clean(b.bodyType, 30).toLowerCase() || 'sedan', color: clean(b.color, 30) || 'White', plate,
          seats: Math.min(60, Math.max(1, int(b.seats) || 5)),
          gearbox: b.gearbox === 'MANUAL' ? 'MANUAL' : 'AUTO', fuel: ['PETROL', 'DIESEL', 'HYBRID', 'ELECTRIC'].includes(b.fuel) ? b.fuel : 'PETROL',
          pricePerDay: price, driverPerDay: driver, selfDrive,
          pickupArea: clean(b.pickupArea, 80) || null, imageUrl: clean(b.imageUrl, 300) || null,
        },
      });
      return this.carCard(car);
    } catch (e: any) {
      if (e?.code === 'P2002') throw new BadRequestException('PLATE_ALREADY_ADDED');
      throw e;
    }
  }

  private async ownCar(userId: string, id: string) {
    const m = await this.myRentalMerchant(userId);
    const car = await this.prisma.rentalCar.findFirst({ where: { id, merchantId: m.id } });
    if (!car) throw new NotFoundException('CAR_NOT_FOUND');
    return { m, car };
  }

  async updateCar(userId: string, id: string, b: any) {
    const { car } = await this.ownCar(userId, id);
    const data: any = {};
    if (b.status !== undefined) {
      if (!['ACTIVE', 'PAUSED', 'GARAGE'].includes(b.status)) throw new BadRequestException('INVALID_STATUS');
      data.status = b.status;
    }
    if (b.pricePerDay !== undefined) { const p = int(b.pricePerDay); if (!(p >= 5_000 && p <= 2_000_000)) throw new BadRequestException('INVALID_PRICE'); data.pricePerDay = p; }
    if (b.driverPerDay !== undefined) { data.driverPerDay = b.driverPerDay === null || b.driverPerDay === '' ? null : int(b.driverPerDay); }
    if (b.color !== undefined) data.color = clean(b.color, 30);
    if (b.pickupArea !== undefined) data.pickupArea = clean(b.pickupArea, 80) || null;
    if (b.selfDrive !== undefined) data.selfDrive = !!b.selfDrive;
    const nextDriver = 'driverPerDay' in data ? data.driverPerDay : car.driverPerDay;
    const nextSelf = 'selfDrive' in data ? data.selfDrive : car.selfDrive;
    if (!nextSelf && nextDriver == null) throw new BadRequestException('OFFER_SELF_DRIVE_OR_A_DRIVER');
    const u = await this.prisma.rentalCar.update({ where: { id }, data });
    return this.carCard(u);
  }

  async uploadPapers(userId: string, id: string, fileBase64: string) {
    await this.ownCar(userId, id);
    const ref = await this.storage.uploadPrivateFile(String(fileBase64 ?? ''), 'rental-papers', 8 * 1024 * 1024);
    if (!ref) throw new BadRequestException('UPLOAD_FAILED');
    await this.prisma.rentalCar.update({ where: { id }, data: { papersRef: ref, ...(await this.resubmitData(id)) } });
    return { ok: true };
  }

  private async resubmitData(id: string) {
    const c = await this.prisma.rentalCar.findUnique({ where: { id }, select: { approval: true } });
    return c?.approval === 'REJECTED' ? { approval: 'PENDING' as const, rejectReason: null } : {};
  }

  async uploadPhoto(userId: string, id: string, imageBase64: string) {
    const { car } = await this.ownCar(userId, id);
    if ((car.photoUrls ?? []).length >= 6) throw new BadRequestException('TOO_MANY_PHOTOS');
    const url = await this.storage.uploadImage(String(imageBase64 ?? ''), 'rental-cars');
    if (!url) throw new BadRequestException('UPLOAD_FAILED');
    const u = await this.prisma.rentalCar.update({ where: { id }, data: { photoUrls: { push: url } } });
    return this.carCard(u);
  }

  async calendar(userId: string, carId: string, month: string) {
    const { car } = await this.ownCar(userId, carId);
    const mm = /^(\d{4})-(\d{2})$/.exec(month || '');
    const y = mm ? Number(mm[1]) : new Date().getFullYear();
    const mo = mm ? Number(mm[2]) - 1 : new Date().getMonth();
    const from = new Date(y, mo, 1), to = new Date(y, mo + 1, 1);
    const [bookings, blocks] = await Promise.all([
      this.prisma.rentalBooking.findMany({
        where: { carId, status: { in: ['REQUESTED', ...BLOCKING_STATUSES] as any }, startAt: { lt: to }, endAt: { gt: from } },
        select: { id: true, status: true, startAt: true, endAt: true },
      }),
      this.prisma.rentalBlock.findMany({ where: { carId, startAt: { lt: to }, endAt: { gt: from } }, select: { id: true, startAt: true, endAt: true, note: true } }),
    ]);
    return { car: this.carCard(car), month: `${y}-${String(mo + 1).padStart(2, '0')}`, bookings, blocks };
  }

  async addBlock(userId: string, carId: string, b: { startAt?: string; endAt?: string; note?: string }) {
    await this.ownCar(userId, carId);
    const start = new Date(String(b.startAt ?? '')), end = new Date(String(b.endAt ?? ''));
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) throw new BadRequestException('INVALID_DATES');
    return this.prisma.$transaction(async (tx: any) => {
      await this.lockCar(tx, carId);
      const busy = await tx.rentalBooking.findFirst({ where: { carId, status: { in: [...BLOCKING_STATUSES] }, startAt: { lt: end }, endAt: { gt: start } }, select: { id: true } });
      if (busy) throw new BadRequestException('A_BOOKING_ALREADY_COVERS_THESE_DATES');
      return tx.rentalBlock.create({ data: { carId, startAt: start, endAt: end, note: clean(b.note, 120) || null } });
    });
  }

  async removeBlock(userId: string, carId: string, blockId: string) {
    await this.ownCar(userId, carId);
    const r = await this.prisma.rentalBlock.deleteMany({ where: { id: blockId, carId } });
    if (!r.count) throw new NotFoundException('BLOCK_NOT_FOUND');
    return { ok: true };
  }

  async shopBookings(userId: string, status?: string) {
    const m = await this.myRentalMerchant(userId);
    const rows = await this.prisma.rentalBooking.findMany({
      where: { merchantId: m.id, ...(status ? { status: status as any } : {}) }, orderBy: { createdAt: 'desc' }, take: 100,
      include: { car: true, customer: { select: { id: true, firstName: true, lastName: true, phone: true } } },
    });
    return rows.map((b: any) => this.shape(b));
  }

  async shopBooking(userId: string, id: string) {
    const m = await this.myRentalMerchant(userId);
    const b = await this.prisma.rentalBooking.findFirst({ where: { id, merchantId: m.id }, include: { car: true, customer: { select: { id: true, firstName: true, lastName: true, phone: true } } } });
    if (!b) throw new NotFoundException('BOOKING_NOT_FOUND');
    return this.shape(b);
  }

  async accept(userId: string, id: string) {
    const m = await this.myRentalMerchant(userId);
    const b = await this.prisma.$transaction(async (tx: any) => {
      const cur = await tx.rentalBooking.findFirst({ where: { id, merchantId: m.id }, include: { car: true } });
      if (!cur) throw new NotFoundException('BOOKING_NOT_FOUND');
      if (cur.status !== 'REQUESTED') throw new BadRequestException('BOOKING_NOT_WAITING_FOR_ANSWER');
      if (cur.answerBy < new Date()) throw new BadRequestException('ANSWER_TIME_PASSED');
      await this.lockCar(tx, cur.carId);
      if (await this.clash(tx, cur.carId, cur.startAt, cur.endAt, id)) throw new BadRequestException('DATES_NOT_AVAILABLE');
      return tx.rentalBooking.update({
        where: { id }, data: { status: 'ACCEPTED', acceptedAt: new Date(), payBy: new Date(Date.now() + RENTAL.PAY_MINUTES * 60_000) },
        include: { car: true },
      });
    });
    this.tell(b.customerId, 'rental:accepted', `${m.businessName} said yes`, `Pay the ${b.depositAmount.toLocaleString()} RWF security deposit within ${RENTAL.PAY_MINUTES} minutes`, { bookingId: id });
    return this.shopBooking(userId, id);
  }

  async decline(userId: string, id: string, reason?: string) {
    const m = await this.myRentalMerchant(userId);
    const r = await this.prisma.rentalBooking.updateMany({ where: { id, merchantId: m.id, status: 'REQUESTED' }, data: { status: 'DECLINED', declineReason: clean(reason, 200) || null } });
    if (r.count !== 1) throw new BadRequestException('BOOKING_NOT_WAITING_FOR_ANSWER');
    const b = await this.prisma.rentalBooking.findUnique({ where: { id }, include: { car: true } });
    this.tell(b!.customerId, 'rental:declined', 'Request declined', `${m.businessName} cannot rent you the ${b!.car.make} ${b!.car.model} for those dates`, { bookingId: id });
    return this.shopBooking(userId, id);
  }

  /** The shop hands over the keys (customer paid the deposit). */
  async handover(userId: string, id: string) {
    const m = await this.myRentalMerchant(userId);
    const r = await this.prisma.rentalBooking.updateMany({ where: { id, merchantId: m.id, status: 'DEPOSIT_PAID' }, data: { status: 'ACTIVE', pickedUpAt: new Date() } });
    if (r.count !== 1) throw new BadRequestException('BOOKING_NOT_READY_FOR_PICKUP');
    return this.shopBooking(userId, id);
  }

  /** The shop cancels after the deposit was paid: the customer gets all of it back. */
  async shopCancel(userId: string, id: string) {
    const m = await this.myRentalMerchant(userId);
    const b = await this.prisma.$transaction(async (tx: any) => {
      const cur = await tx.rentalBooking.findFirst({ where: { id, merchantId: m.id } });
      if (!cur) throw new NotFoundException('BOOKING_NOT_FOUND');
      if (!['ACCEPTED', 'DEPOSIT_PAID'].includes(cur.status)) throw new BadRequestException('CANNOT_CANCEL_NOW');
      const r = await tx.rentalBooking.updateMany({ where: { id, status: cur.status }, data: { status: 'CANCELLED', cancelledBy: 'SHOP' } });
      if (r.count !== 1) throw new BadRequestException('BOOKING_CHANGED');
      if (cur.status === 'DEPOSIT_PAID') {
        await this.credit(tx, cur.customerId, cur.depositAmount, `RENTAL_DEPOSIT_REFUND:${id}`, 'Security deposit refunded — the shop cancelled');
        await tx.rentalBooking.update({ where: { id }, data: { depositRefunded: cur.depositAmount } });
      }
      return cur;
    });
    this.tell(b.customerId, 'rental:cancelled', 'Rental cancelled by the shop', 'Your security deposit is back in your Zana wallet', { bookingId: id });
    return this.shopBooking(userId, id);
  }

  /** Car is back. Fine = deposit refunded in full. Damage = Zana looks at it and decides. */
  async markReturned(userId: string, id: string, b: { fuelLevel?: string; km?: number; damageNote?: string }) {
    const m = await this.myRentalMerchant(userId);
    const fuel = clean(b.fuelLevel, 20) || null;
    const km = b.km == null || b.km === ('' as any) ? null : int(b.km);
    if (km != null && !(km >= 0 && km < 2_000_000)) throw new BadRequestException('INVALID_KM');
    const damage = clean(b.damageNote, 800);
    const res = await this.prisma.$transaction(async (tx: any) => {
      const cur = await tx.rentalBooking.findFirst({ where: { id, merchantId: m.id } });
      if (!cur) throw new NotFoundException('BOOKING_NOT_FOUND');
      if (cur.status !== 'ACTIVE') throw new BadRequestException('CAR_IS_NOT_OUT');
      const now = new Date();
      if (damage) {
        const r = await tx.rentalBooking.updateMany({ where: { id, status: 'ACTIVE' }, data: { status: 'DISPUTED', returnedAt: now, fuelLevel: fuel, kmAtReturn: km, damageNote: damage } });
        if (r.count !== 1) throw new BadRequestException('BOOKING_CHANGED');
        return { disputed: true, cur };
      }
      const r = await tx.rentalBooking.updateMany({ where: { id, status: 'ACTIVE' }, data: { status: 'COMPLETED', returnedAt: now, completedAt: now, fuelLevel: fuel, kmAtReturn: km, depositRefunded: cur.depositAmount } });
      if (r.count !== 1) throw new BadRequestException('BOOKING_CHANGED');
      await this.credit(tx, cur.customerId, cur.depositAmount, `RENTAL_DEPOSIT_REFUND:${id}`, 'Security deposit refunded — car returned');
      const taken = await this.collectCommission(tx, cur);
      await tx.rentalBooking.update({ where: { id }, data: { commissionCollected: taken } });
      return { disputed: false, cur };
    });
    if (res.disputed) {
      const admins = await this.prisma.user.findMany({ where: { role: 'ADMIN' as any }, select: { id: true } });
      for (const a of admins) this.tell(a.id, 'rental:dispute', 'Rental damage report', `${m.businessName} reported damage on a returned car`, { bookingId: id });
      this.tell(res.cur.customerId, 'rental:dispute', 'The shop reported damage', 'Zana is reviewing it. Your deposit stays on hold until then.', { bookingId: id });
    } else {
      this.tell(res.cur.customerId, 'rental:refunded', 'Deposit refunded', `${res.cur.depositAmount.toLocaleString()} RWF is back in your Zana wallet`, { bookingId: id });
    }
    return this.shopBooking(userId, id);
  }

  // ───────────────────────── admin ─────────────────────────

  who(user: { sub: string; role: string; accessRole?: string }): Staff {
    const admin = user.role === 'ADMIN';
    return { userId: user.sub, admin, accessRole: admin ? 'ADMIN' : user.accessRole || 'OPERATIONS' };
  }
  private canAct(s: Staff) { return s.admin || s.accessRole === 'OPERATIONS'; }

  async adminCars(approval?: string) {
    const rows = await this.prisma.rentalCar.findMany({
      where: approval && ['PENDING', 'APPROVED', 'REJECTED'].includes(approval) ? { approval: approval as any } : {},
      orderBy: { createdAt: 'desc' }, take: 200, include: { merchant: { select: { id: true, businessName: true, status: true } } },
    });
    return rows.map((c: any) => ({ ...this.carCard(c), rejectReason: c.rejectReason, hasPapers: !!c.papersRef, shopStatus: c.merchant.status }));
  }

  async adminPapers(carId: string) {
    const c = await this.prisma.rentalCar.findUnique({ where: { id: carId }, select: { papersRef: true } });
    if (!c?.papersRef) throw new NotFoundException('NO_PAPERS');
    return { url: this.storage.signedUrl(c.papersRef, 600) };
  }

  async adminReviewCar(s: Staff, id: string, approve: boolean, reason?: string) {
    if (!this.canAct(s)) throw new ForbiddenException('Not allowed');
    if (!approve && !clean(reason, 200)) throw new BadRequestException('REASON_REQUIRED');
    const car = await this.prisma.rentalCar.findUnique({ where: { id }, include: { merchant: true } });
    if (!car) throw new NotFoundException('CAR_NOT_FOUND');
    if (approve && !car.papersRef) throw new BadRequestException('PAPERS_MISSING');
    const u = await this.prisma.rentalCar.update({ where: { id }, data: approve ? { approval: 'APPROVED', rejectReason: null } : { approval: 'REJECTED', rejectReason: clean(reason, 200) } });
    this.tell(car.merchant.userId, 'rental:car-review', approve ? 'Car approved' : 'Car needs changes', `${car.make} ${car.model} ${car.plate}${approve ? ' is now live' : `: ${clean(reason, 200)}`}`, { carId: id });
    return this.carCard(u);
  }

  async adminBookings(status?: string) {
    const rows = await this.prisma.rentalBooking.findMany({
      where: status ? { status: status as any } : {}, orderBy: { createdAt: 'desc' }, take: 200,
      include: { car: true, merchant: { select: { id: true, businessName: true, businessAddress: true } }, customer: { select: { id: true, firstName: true, lastName: true, phone: true } } },
    });
    return rows.map((b: any) => this.shape(b));
  }

  async adminResolve(s: Staff, id: string, body: { refundToCustomer?: number; note?: string }) {
    if (!this.canAct(s)) throw new ForbiddenException('Not allowed');
    const note = clean(body.note, 500);
    if (note.length < 5) throw new BadRequestException('NOTE_REQUIRED');
    const out = await this.prisma.$transaction(async (tx: any) => {
      const cur = await tx.rentalBooking.findUnique({ where: { id }, include: { merchant: true } });
      if (!cur) throw new NotFoundException('BOOKING_NOT_FOUND');
      if (cur.status !== 'DISPUTED') throw new BadRequestException('NOT_IN_DISPUTE');
      const split = resolveSplit(cur.depositAmount, int(body.refundToCustomer));
      if (!split) throw new BadRequestException('INVALID_REFUND_AMOUNT');
      const r = await tx.rentalBooking.updateMany({
        where: { id, status: 'DISPUTED' },
        data: { status: 'COMPLETED', completedAt: new Date(), depositRefunded: split.refund, depositToShop: split.toShop, resolutionNote: note, resolvedById: s.userId },
      });
      if (r.count !== 1) throw new BadRequestException('BOOKING_CHANGED');
      await this.credit(tx, cur.customerId, split.refund, `RENTAL_DEPOSIT_REFUND:${id}`, 'Security deposit refunded after review');
      await this.credit(tx, cur.merchant.userId, split.toShop, `RENTAL_DEPOSIT_TO_SHOP:${id}`, 'Deposit paid to the shop after a damage review');
      const taken = await this.collectCommission(tx, cur);
      await tx.rentalBooking.update({ where: { id }, data: { commissionCollected: taken } });
      return { cur, split };
    });
    this.tell(out.cur.customerId, 'rental:resolved', 'Damage review finished', `${out.split.refund.toLocaleString()} RWF of your deposit went back to your wallet`, { bookingId: id });
    this.tell(out.cur.merchant.userId, 'rental:resolved', 'Damage review finished', `${out.split.toShop.toLocaleString()} RWF of the deposit was paid to you`, { bookingId: id });
    return { ok: true, ...out.split };
  }

  // ───────────────────────── timers ─────────────────────────

  /** Run every minute: unanswered requests and unpaid acceptances lapse. */
  async expireStale(now = new Date()) {
    const a = await this.prisma.rentalBooking.updateMany({ where: { status: 'REQUESTED', answerBy: { lt: now } }, data: { status: 'EXPIRED' } });
    const b = await this.prisma.rentalBooking.updateMany({ where: { status: 'ACCEPTED', payBy: { lt: now } }, data: { status: 'EXPIRED' } });
    return { requests: a.count, unpaid: b.count };
  }
}
