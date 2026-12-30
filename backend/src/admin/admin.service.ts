import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { DriversService } from '../drivers/drivers.service';
import { UserRole, UserStatus, DriverApprovalStatus, MerchantStatus, ProductStatus, DriverMode } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { StorageService } from '../deliveries/storage.service';
import { EmailService } from '../email/email.service';
import { SmsService } from '../sms/sms.service';

@Injectable()
export class AdminService {
  constructor(
    private prisma: PrismaService,
    private driversService: DriversService,
    private storage: StorageService,
    private emailService: EmailService,
    private smsService: SmsService,
  ) {}

  // ─── OVERVIEW ────────────────────────────────────────────────────────────

  // Genuinely never existed on the backend at all — the dashboard UI for
  // this (volume, GMV, commission, completion rate, cash/digital split,
  // outstanding commission debt) was already built and calling this,
  // but nothing here ever answered it.
  // Previously a UI shell with nothing behind it — the admin
  // Notifications page called this endpoint and got a 404 every time.
  // Resolves the chosen audience to real recipients, then sends via
  // the requested channel. Capped per audience so a slip of the finger
  // ("All customers") can't silently fire off an unbounded number of
  // real SMS sends — a genuine cost risk, not just a UX guardrail.
  private readonly NOTIFICATION_AUDIENCE_CAP = 500;

  // Previously the only way to email anyone was through the audience
  // system, which requires a registered Zana user — no way to just
  // type an arbitrary address and send something (a partner, a press
  // contact, a foreign applicant before they're in the system at all).
  async sendCustomEmail(to: string, subject: string, message: string) {
    const ok = await this.emailService.sendCustom(to, subject, message);
    return { to, subject, sent: ok };
  }

  async sendNotification(data: { audience: string; channel: string; targetId?: string; title?: string; message: string }) {
    let recipients: { id: string; phone: string; email: string | null }[] = [];

    if (data.audience === 'Specific user') {
      if (!data.targetId) throw new BadRequestException('targetId is required for a specific user');
      const user = await this.prisma.user.findFirst({
        where: { OR: [{ id: data.targetId }, { phone: data.targetId }] },
        select: { id: true, phone: true, email: true },
      });
      if (!user) throw new NotFoundException('User not found');
      recipients = [user];
    } else {
      const roleMap: Record<string, UserRole> = {
        'All customers': 'CUSTOMER' as UserRole,
        'All drivers': 'DRIVER' as UserRole,
        'All merchants': 'MERCHANT' as UserRole,
      };
      const role = roleMap[data.audience];
      if (!role) throw new BadRequestException('Unknown audience');
      recipients = await this.prisma.user.findMany({
        where: { role },
        select: { id: true, phone: true, email: true },
        take: this.NOTIFICATION_AUDIENCE_CAP,
      });
    }

    let sent = 0;
    let failed = 0;

    for (const r of recipients) {
      let ok = false;
      if (data.channel === 'Email') {
        if (r.email) ok = await this.emailService.sendCustom(r.email, data.title || 'Zana Ride', data.message);
      } else if (data.channel === 'SMS') {
        ok = await this.smsService.send(r.phone, data.message);
      } else if (data.channel === 'Push') {
        // Push genuinely isn't wired up yet — Firebase Cloud Messaging
        // needs its own setup, same shape as today's LiveKit work.
        // Reporting this honestly as a failure rather than pretending
        // to send is the whole point of not silently no-opping here.
        ok = false;
      }
      if (ok) sent++; else failed++;
    }

    return { audience: data.audience, channel: data.channel, recipientCount: recipients.length, sent, failed };
  }

  async getLiveOperations() {
    const activeStatuses = ['DRIVER_ASSIGNED','DRIVER_EN_ROUTE','DRIVER_ARRIVED','RIDE_IN_PROGRESS'];
    const [drivers, trips, searching, deliveries] = await Promise.all([
      this.prisma.driver.findMany({
        where: { approvalStatus: 'APPROVED', onlineStatus: { in: ['ONLINE','BUSY'] }, lastLat: { not: null }, lastLng: { not: null } },
        select: { id: true, lastLat: true, lastLng: true, lastLocationAt: true, onlineStatus: true, serviceType: true, driverMode: true, plate: true, rating: true, user: { select: { firstName: true, lastName: true, phone: true } } },
      }),
      this.prisma.trip.findMany({
        where: { status: { in: activeStatuses as any } },
        orderBy: { requestedAt: 'desc' },
        take: 200,
        include: { customer: { select: { firstName: true, lastName: true, phone: true, role: true } }, driver: { select: { id: true, lastLat: true, lastLng: true, plate: true, serviceType: true, user: { select: { firstName: true, lastName: true, phone: true } } } } },
      }),
      this.prisma.trip.count({ where: { status: 'SEARCHING_DRIVER' } }),
      this.prisma.delivery.findMany({
        where: { status: { in: ['COURIER_ASSIGNED', 'PICKED_UP'] } },
        orderBy: { createdAt: 'desc' }, take: 200,
        include: {
          customer: { select: { firstName: true, lastName: true, phone: true } },
          driver: { select: { id: true, lastLat: true, lastLng: true, plate: true, user: { select: { firstName: true, lastName: true, phone: true } } } },
          merchant: { select: { businessName: true, user: { select: { phone: true, firstName: true, lastName: true } } } },
          order: { include: { market: true } },
        },
      }),
    ]);

    const agentIds = (deliveries as any[]).map(d => d.order?.agentId).filter(Boolean);
    const agents = agentIds.length ? await this.prisma.agent.findMany({ where: { id: { in: agentIds } }, include: { user: { select: { firstName: true, lastName: true, phone: true } } } }) : [];
    const agentById = new Map(agents.map(a => [a.id, a]));

    const freshCutoff = Date.now() - 120000;
    const driverRows = drivers.map(d => ({
      id: d.id, lat: d.lastLat, lng: d.lastLng, status: d.onlineStatus, serviceType: d.serviceType, driverMode: d.driverMode,
      plate: d.plate, rating: d.rating, name: [d.user.firstName,d.user.lastName].filter(Boolean).join(' ') || 'Driver',
      phone: d.user.phone, locationFresh: !!d.lastLocationAt && new Date(d.lastLocationAt).getTime() >= freshCutoff,
      lastLocationAt: d.lastLocationAt,
    }));
    return {
      generatedAt: new Date(),
      kpis: {
        onlineDrivers: driverRows.filter(d => d.status === 'ONLINE').length,
        busyDrivers: driverRows.filter(d => d.status === 'BUSY').length,
        activeRides: trips.length,
        searchingRides: searching,
      },
      drivers: driverRows,
      deliveries: (deliveries as any[]).map(d => {
        const merchantName = [d.merchant?.user?.firstName, d.merchant?.user?.lastName].filter(Boolean).join(' ');
        const agent = d.order?.agentId ? agentById.get(d.order.agentId) : undefined;
        return {
          id: d.id, trackingCode: d.trackingCode, status: d.status, itemDescription: d.itemDescription,
          pickupAddress: d.pickupAddress, pickup: { lat: d.pickupLat, lng: d.pickupLng },
          dropoffAddress: d.dropoffAddress, dropoff: { lat: d.dropoffLat, lng: d.dropoffLng },
          receiverName: d.receiverName || [d.customer?.firstName,d.customer?.lastName].filter(Boolean).join(' ') || null,
          receiverPhone: d.receiverPhone,
          pickupContactName: (agent ? ([agent.user.firstName, agent.user.lastName].filter(Boolean).join(' ') || 'Market agent') : null) || d.order?.market?.pickupContactName || merchantName || d.merchant?.businessName || [d.customer?.firstName,d.customer?.lastName].filter(Boolean).join(' ') || 'Pickup contact',
          pickupPhone: agent?.user.phone || d.order?.market?.pickupPhone || d.merchant?.user?.phone || d.customer?.phone || null,
          driver: d.driver ? { id: d.driver.id, lat: d.driver.lastLat, lng: d.driver.lastLng, plate: d.driver.plate, name: [d.driver.user.firstName,d.driver.user.lastName].filter(Boolean).join(' ') || 'Driver' } : null,
        };
      }),
      rides: trips.map(t => ({
        id: t.id, status: t.status, serviceType: t.serviceType, fare: t.finalFare ?? t.estimatedFare,
        pickupAddress: t.pickupAddress, destinationAddress: t.destinationAddress,
        pickup: { lat: t.pickupLat, lng: t.pickupLng }, destination: { lat: t.destinationLat, lng: t.destinationLng },
        requestedAt: t.requestedAt, customer: t.customer,
        driver: t.driver ? { id: t.driver.id, lat: t.driver.lastLat, lng: t.driver.lastLng, plate: t.driver.plate, serviceType: t.driver.serviceType, name: [t.driver.user.firstName,t.driver.user.lastName].filter(Boolean).join(' ') || 'Driver' } : null,
      })),
    };
  }

  async getDeliveryKpis(period: 'today' | 'week' | 'month' = 'today') {
    const now = new Date();
    const since = new Date(now);
    if (period === 'today') since.setHours(0, 0, 0, 0);
    else if (period === 'week') since.setDate(since.getDate() - 7);
    else since.setMonth(since.getMonth() - 1);

    const [created, delivered, cashDelivered, digitalDelivered, commissions, outstandingDebt] = await Promise.all([
      this.prisma.delivery.count({ where: { createdAt: { gte: since } } }),
      this.prisma.delivery.findMany({ where: { deliveredAt: { gte: since } }, select: { fee: true, paymentMethod: true } }),
      this.prisma.delivery.aggregate({ where: { deliveredAt: { gte: since }, paymentMethod: 'CASH' }, _sum: { fee: true } }),
      this.prisma.delivery.aggregate({ where: { deliveredAt: { gte: since }, paymentMethod: { not: 'CASH' } }, _sum: { fee: true } }),
      this.prisma.commission.aggregate({ where: { createdAt: { gte: since }, deliveryId: { not: null } }, _sum: { amount: true } }),
      // Outstanding debt is a current balance, not a period metric — it
      // always reflects everything unpaid right now, regardless of when
      // it was created.
      this.prisma.commissionDebt.aggregate({ where: { paidAt: null }, _sum: { amount: true } }),
    ]);

    const gmv = delivered.reduce((s, d) => s + d.fee, 0);

    return {
      volume: { delivered: delivered.length },
      performance: { completionRate: created > 0 ? Math.round((delivered.length / created) * 100) : 0 },
      financial: {
        gmv,
        zanaCommission: commissions._sum.amount ?? 0,
        cashGmv: cashDelivered._sum.fee ?? 0,
        digitalGmv: digitalDelivered._sum.fee ?? 0,
        outstandingCommissionDebt: outstandingDebt._sum.amount ?? 0,
      },
    };
  }

  // Previously an admin who wanted to find "that driver with plate
  // RAD 123" or "order for +250788..." had to already know which page
  // to look on and scroll through it manually. One query now checks
  // people (by name/phone/email/plate), merchants, products, and the
  // three transaction types by their id or tracking code.
  async globalSearch(q: string) {
    const query = q.trim();
    if (!query) return { people: [], merchants: [], products: [], trips: [], deliveries: [], orders: [] };

    const [people, merchants, products, trips, deliveries, orders] = await Promise.all([
      this.prisma.user.findMany({
        where: {
          OR: [
            { firstName: { contains: query, mode: 'insensitive' } },
            { lastName: { contains: query, mode: 'insensitive' } },
            { phone: { contains: query } },
            { email: { contains: query, mode: 'insensitive' } },
            { driver: { plate: { contains: query, mode: 'insensitive' } } },
          ],
        },
        include: { driver: true, merchant: true, agent: true },
        take: 15,
      }),
      this.prisma.merchant.findMany({
        where: { businessName: { contains: query, mode: 'insensitive' } },
        include: { user: true },
        take: 10,
      }),
      this.prisma.product.findMany({
        where: { name: { contains: query, mode: 'insensitive' } },
        include: { merchant: true, market: true },
        take: 10,
      }),
      this.prisma.trip.findMany({
        where: { id: { contains: query, mode: 'insensitive' } },
        include: { customer: true, driver: { include: { user: true } } },
        take: 10,
      }),
      this.prisma.delivery.findMany({
        where: {
          OR: [
            { id: { contains: query, mode: 'insensitive' } },
            { trackingCode: { contains: query, mode: 'insensitive' } },
          ],
        },
        include: { customer: true, driver: { include: { user: true } } },
        take: 10,
      }),
      this.prisma.order.findMany({
        where: { id: { contains: query, mode: 'insensitive' } },
        include: { customer: true, merchant: true, market: true },
        take: 10,
      }),
    ]);

    return { people, merchants, products, trips, deliveries, orders };
  }


  // Production data-integrity monitor. This is intentionally read-only:
  // it surfaces reconciliation risks without mutating live financial or
  // operational records.
  /** Is file storage set up? Without it no upload (documents, photos, logos) can be saved. */
  storageStatus() { return this.storage.status(); }

  async getSystemHealth() {
    const staleLocationCutoff = new Date(Date.now() - 5 * 60 * 1000);
    const pendingWalletCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const [
      users, drivers, merchants, agents, staff,
      openSos, unverifiedDriverDocs, pendingMerchants, pendingProducts,
      pendingOrders, assignedDeliveries, onlineDrivers,
      negativeWallets, staleWalletTransactions, walletBalanceMismatches,
      orphanStaffMembers, staffUserStatusMismatches,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.driver.count(),
      this.prisma.merchant.count(),
      this.prisma.agent.count(),
      this.prisma.staffMember.count(),
      this.prisma.sosAlert.count({ where: { status: { not: 'RESOLVED' } } }),
      this.prisma.driverDocument.count({ where: { verified: false } }),
      this.prisma.merchant.count({ where: { status: 'PENDING' } }),
      this.prisma.product.count({ where: { status: 'PENDING' } }),
      this.prisma.order.count({ where: { status: { in: ['PENDING', 'PREPARING'] } } }),
      this.prisma.delivery.count({ where: { status: { in: ['COURIER_ASSIGNED', 'PICKED_UP'] } } }),
      this.prisma.driver.count({ where: { onlineStatus: { in: ['ONLINE', 'BUSY'] } } }),
      this.prisma.$queryRaw<Array<{ count: bigint }>>`SELECT COUNT(*)::bigint AS count FROM "Wallet" WHERE balance < 0`,
      this.prisma.$queryRaw<Array<{ count: bigint }>>`SELECT COUNT(*)::bigint AS count FROM "WalletTransaction" WHERE status = 'PENDING' AND "createdAt" < ${pendingWalletCutoff}`,
      this.prisma.$queryRaw<Array<{ count: bigint }>>`SELECT COUNT(*)::bigint AS count FROM "WalletTransaction" wt JOIN "Wallet" w ON w.id = wt."walletId" WHERE wt.status = 'COMPLETED' AND wt."balanceAfter" <> wt."balanceBefore" + wt.amount`,
      this.prisma.$queryRaw<Array<{ count: bigint }>>`SELECT COUNT(*)::bigint AS count FROM "StaffMember" WHERE "userId" IS NULL`,
      this.prisma.$queryRaw<Array<{ count: bigint }>>`SELECT COUNT(*)::bigint AS count FROM "StaffMember" s JOIN "User" u ON u.id = s."userId" WHERE (s.active = true AND u.status <> 'ACTIVE') OR (s.active = false AND u.status = 'ACTIVE')`,
    ]);

    const staleOnlineDrivers = await this.prisma.driver.count({
      where: { onlineStatus: { in: ['ONLINE', 'BUSY'] }, OR: [{ lastLocationAt: null }, { lastLocationAt: { lt: staleLocationCutoff } }] },
    });

    const n = (v: Array<{ count: bigint }>) => Number(v[0]?.count ?? 0);
    const findings = [
      { key: 'negative_wallets', severity: 'critical', count: n(negativeWallets), title: 'Negative wallet balances', detail: 'Completed wallet activity has pushed one or more wallets below zero.' },
      { key: 'wallet_balance_mismatch', severity: 'critical', count: n(walletBalanceMismatches), title: 'Wallet ledger mismatches', detail: 'A completed transaction balanceAfter does not equal balanceBefore + amount.' },
      { key: 'orphan_staff', severity: 'high', count: n(orphanStaffMembers), title: 'Staff without user accounts', detail: 'Staff records cannot authenticate or be centrally suspended.' },
      { key: 'staff_status_mismatch', severity: 'high', count: n(staffUserStatusMismatches), title: 'Staff/user status mismatch', detail: 'Staff active state and linked user status disagree.' },
      { key: 'stale_online_drivers', severity: 'high', count: staleOnlineDrivers, title: 'Stale online drivers', detail: 'Drivers appear online/busy but have no location update in the last five minutes.' },
      { key: 'pending_wallet_transactions', severity: 'medium', count: n(staleWalletTransactions), title: 'Wallet transactions pending >24h', detail: 'Pending wallet transactions need reconciliation or expiry handling.' },
      { key: 'open_sos', severity: 'high', count: openSos, title: 'Open SOS alerts', detail: 'Safety alerts still require acknowledgement or resolution.' },
      { key: 'unverified_driver_docs', severity: 'medium', count: unverifiedDriverDocs, title: 'Unverified driver documents', detail: 'Driver documents remain pending review.' },
      { key: 'pending_merchants', severity: 'medium', count: pendingMerchants, title: 'Pending merchants', detail: 'Merchant applications are waiting for approval.' },
      { key: 'pending_products', severity: 'medium', count: pendingProducts, title: 'Pending products', detail: 'Products are waiting for admin review.' },
      { key: 'pending_orders', severity: 'medium', count: pendingOrders, title: 'Pending/preparing orders', detail: 'Orders are still in operational processing states.' },
      { key: 'active_deliveries', severity: 'info', count: assignedDeliveries, title: 'Active deliveries', detail: 'Deliveries are assigned or picked up and need operational monitoring.' },
    ];

    return {
      generatedAt: new Date(),
      healthy: findings.filter(f => f.severity === 'critical' || f.severity === 'high').every(f => f.count === 0),
      summary: { users, drivers, merchants, agents, staff, onlineDrivers },
      findings,
    };
  }

  /** Everything that is waiting on a person, grouped, so staff do not have to open each page to find out. */
  async getActionCentre() {
    const [sos, support, escalatedChats, drivers, driverDocs, riders, merchants, products, combos, packaging, refunds, orders] = await Promise.all([
      this.prisma.sosAlert.count({ where: { status: { not: 'RESOLVED' } } }),
      this.prisma.supportChat.count({ where: { status: 'open' } }),
      this.prisma.supportChat.count({ where: { status: { in: ['open', 'assigned'] }, escalationLevel: { gt: 0 } } }),
      this.prisma.driver.count({ where: { approvalStatus: 'PENDING' } }),
      this.prisma.driverDocument.count({ where: { reviewStatus: 'PENDING' } }),
      this.prisma.riderRegistration.count({ where: { status: 'NEW' } }),
      this.prisma.merchant.count({ where: { status: 'PENDING' } }),
      this.prisma.product.count({ where: { status: 'PENDING' } }),
      this.prisma.merchantPromotion.count({ where: { status: 'PENDING' } }),
      this.prisma.packagingSupplyRequest.count({ where: { status: 'PENDING' } }),
      this.prisma.topUpRefund.count({ where: { status: 'REQUESTED' } }),
      this.prisma.order.count({ where: { status: 'PENDING' } }),
    ]);
    const item = (key: string, label: string, count: number, href: string, urgent = false) => ({ key, label, count, href, urgent });
    const groups = [
      { key: 'urgent', title: 'Safety & support', items: [
        item('sos', 'Open SOS alerts', sos, '/dashboard/safety', true),
        item('support', 'Support chats waiting', support, '/dashboard/support', true),
        item('support-escalated', 'Escalated support conversations', escalatedChats, '/dashboard/support', true),
      ] },
      { key: 'people', title: 'People to approve', items: [
        item('drivers', 'Driver applications', drivers, '/dashboard/drivers'),
        item('driverDocs', 'Driver documents to verify', driverDocs, '/dashboard/driver-operations'),
        item('riders', 'Rider applications', riders, '/dashboard/rider-registrations'),
        item('merchants', 'Merchant registrations', merchants, '/dashboard/merchant-registrations'),
      ] },
      { key: 'commerce', title: 'Commerce to review', items: [
        item('products', 'Products awaiting approval', products, '/dashboard/products'),
        item('combos', 'Combo promotions', combos, '/dashboard/merchant-promotions'),
        item('packaging', 'Packaging requests', packaging, '/dashboard/packaging'),
        item('orders', 'New orders not yet accepted', orders, '/dashboard/orders'),
      ] },
      { key: 'money', title: 'Money', items: [
        item('refunds', 'Top-up refund requests', refunds, '/dashboard/topup-refunds'),
      ] },
    ];
    const total = groups.reduce((n, g) => n + g.items.reduce((m, i) => m + i.count, 0), 0);
    return { total, groups, at: new Date().toISOString() };
  }

  async getOverview() {
    const [
      totalUsers, customers, merchants, drivers, agents,
      activeRides, activeDeliveries,
      pendingDrivers, pendingMerchants, pendingProducts,
      totalRevenue, totalDeliveries, deliveryRevenue,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { role: 'CUSTOMER' } }),
      this.prisma.user.count({ where: { role: 'MERCHANT' } }),
      this.prisma.user.count({ where: { role: 'DRIVER' } }),
      this.prisma.user.count({ where: { role: 'AGENT' } }),
      this.prisma.trip.count({ where: { status: { in: ['DRIVER_ASSIGNED', 'DRIVER_EN_ROUTE', 'DRIVER_ARRIVED', 'RIDE_IN_PROGRESS'] } } }),
      this.prisma.delivery.count({ where: { status: { in: ['REQUESTED', 'COURIER_ASSIGNED', 'PICKED_UP'] } } }),
      this.prisma.driver.count({ where: { approvalStatus: 'PENDING' } }),
      this.prisma.merchant.count({ where: { status: 'PENDING' } }),
      this.prisma.product.count({ where: { status: 'PENDING' } }),
      this.prisma.trip.aggregate({ where: { status: 'RIDE_COMPLETED' }, _sum: { finalFare: true, estimatedFare: true } }),
      // Previously entirely absent from this overview — only rides had a
      // total count and revenue figure at all, even though deliveries
      // are a genuine, separate revenue stream this dashboard is
      // supposed to answer "where is the money" for.
      this.prisma.delivery.count({ where: { status: 'DELIVERED' } }),
      this.prisma.delivery.aggregate({ where: { status: 'DELIVERED' }, _sum: { fee: true } }),
    ]);

    return {
      totalUsers, customers, merchants, drivers, agents,
      activeRides, activeDeliveries,
      pendingDrivers, pendingMerchants, pendingProducts,
      totalRevenue: totalRevenue._sum.finalFare ?? totalRevenue._sum.estimatedFare ?? 0,
      totalDeliveries,
      deliveryRevenue: deliveryRevenue._sum.fee ?? 0,
    };
  }

  // ─── USERS ────────────────────────────────────────────────────────────────

  async getUsers(role?: UserRole, status?: UserStatus, search?: string) {
    return this.prisma.user.findMany({
      where: {
        ...(role ? { role } : {}),
        ...(status ? { status } : {}),
        ...(search ? {
          OR: [
            { firstName: { contains: search, mode: 'insensitive' } },
            { lastName: { contains: search, mode: 'insensitive' } },
            { phone: { contains: search } },
            { email: { contains: search, mode: 'insensitive' } },
          ],
        } : {}),
      },
      include: { wallet: true, driver: true, merchant: true, agent: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async updateUserStatus(userId: string, status: UserStatus) {
    return this.prisma.user.update({ where: { id: userId }, data: { status } });
  }

  async adminResetUserPassword(actorId: string, userId: string, newPassword: string) {
    if (!newPassword || newPassword.length < 6) throw new BadRequestException('PASSWORD_TOO_SHORT');
    const target = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, phone: true, email: true, firstName: true, lastName: true, role: true },
    });
    if (!target) throw new NotFoundException('User not found');
    if (target.id === actorId) throw new BadRequestException('USE_ACCOUNT_PASSWORD_CHANGE');
    const hashed = await bcrypt.hash(newPassword, 12);
    await this.prisma.user.update({ where: { id: userId }, data: { password: hashed } });
    await this.prisma.trustedDevice.updateMany({ where: { userId: userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await this.prisma.auditLog.create({
      data: {
        actorId,
        action: 'ADMIN_USER_PASSWORD_RESET',
        entityType: 'User',
        entityId: userId,
        metadataJson: JSON.stringify({ targetRole: target.role, targetPhone: target.phone, targetEmail: target.email }),
      },
    });
    return { reset: true, user: { id: target.id, firstName: target.firstName, lastName: target.lastName, phone: target.phone, email: target.email, role: target.role } };
  }

  // Same drill-down gap as drivers — a customer's join date and ride
  // history had no view at all beyond the flat list.
  async getUserDetail(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        wallet: true,
        driver: { include: { documents: true } },
        merchant: true,
        agent: true,
        tripsAsCustomer: { orderBy: { requestedAt: 'desc' }, take: 20, include: { driver: { include: { user: { select: { firstName: true } } } } } },
      },
    });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  // ─── DRIVERS ──────────────────────────────────────────────────────────────

  async getDrivers(approvalStatus?: DriverApprovalStatus) {
    return this.prisma.driver.findMany({
      where: approvalStatus ? { approvalStatus } : {},
      include: { user: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async approveDriver(driverId: string) {
    const out = await this.prisma.driver.update({ where: { id: driverId }, data: { approvalStatus: 'APPROVED' } });
    void this.decisionMail('driver', driverId, 'APPROVED');
    return out;
  }

  async rejectDriver(driverId: string, reason?: string) {
    const out = await this.prisma.driver.update({ where: { id: driverId }, data: { approvalStatus: 'REJECTED' } });
    void this.decisionMail('driver', driverId, 'REJECTED', reason);
    return out;
  }

  async suspendDriver(driverId: string) {
    const out = await this.prisma.driver.update({ where: { id: driverId }, data: { approvalStatus: 'SUSPENDED' } });
    void this.decisionMail('driver', driverId, 'SUSPENDED');
    return out;
  }

  // Branded email to the person whose application was decided. Best effort: never blocks or fails the decision.
  private async decisionMail(kind: 'driver' | 'merchant', id: string, status: 'APPROVED' | 'REJECTED' | 'SUSPENDED', reason?: string) {
    try {
      const rec: any = kind === 'driver'
        ? await this.prisma.driver.findUnique({ where: { id }, select: { user: { select: { email: true, firstName: true } } } })
        : await this.prisma.merchant.findUnique({ where: { id }, select: { businessName: true, merchantType: true, user: { select: { email: true, firstName: true } } } });
      const to = rec?.user?.email;
      if (!to) return;
      const name = rec.user.firstName || (kind === 'merchant' ? rec.businessName : '') || 'there';
      const audience = kind === 'driver' ? 'DRIVER' : 'SHOP';
      const url = kind === 'driver' ? 'https://driver.zanaride.rw' : 'https://merchant.zanaride.rw';
      const clean = String(reason ?? '').trim().slice(0, 500);
      if (status === 'APPROVED') {
        const rental = kind === 'merchant' && rec.merchantType === 'CAR_RENTAL';
        await this.emailService.sendNotice(to, kind === 'driver' ? 'You are approved to drive with Zana' : `${rec.businessName} is approved on Zana`, {
          preheader: kind === 'driver' ? 'Go online and take your first ride.' : 'Your shop is approved. Go live in three steps.',
          kicker: 'Application approved',
          title: kind === 'driver' ? `Welcome to Zana, ${name}` : `Welcome to Zana, ${rec.businessName}`,
          paragraphs: [kind === 'driver'
            ? 'Our team checked your documents and you are approved. You can now go online in the Zana driver app.'
            : 'Our team checked your documents and your business is approved. You can now sign in to the Zana shop app.'],
          steps: kind === 'driver'
            ? ['Open the Zana driver app and sign in', 'Check your vehicle and documents are up to date', 'Slide to go online and wait for your first request']
            : rental
              ? ['Add your cars with photos, prices and papers', 'Set your pick-up area', 'Switch a car to Available so riders can request it']
              : ['Add your products with photos and prices', 'Set your opening hours', 'Switch your shop to open'],
          button: { label: kind === 'driver' ? 'Open the driver app' : 'Open the shop app', url },
          audience, hero: rental ? 'car' : 'dark',
          tip: kind === 'driver' ? 'Keep your documents valid. We remind you before they expire.' : 'Clear photos get your first order or request faster.',
        });
      } else if (status === 'REJECTED') {
        await this.emailService.sendNotice(to, 'About your Zana application', {
          preheader: 'We could not approve your application yet.',
          kicker: 'Application update',
          title: 'We could not approve your application yet',
          paragraphs: [clean ? `Reason: ${clean}` : 'Some of your details or documents need to be corrected.', 'You can fix this and apply again. If you think this is a mistake, reply to this email and our team will help.'],
          button: { label: 'Open the app', url }, audience, tone: 'warning',
        });
      } else {
        await this.emailService.sendNotice(to, 'Your Zana account is suspended', {
          preheader: 'Your account is suspended for now.',
          kicker: 'Account update',
          title: 'Your account is suspended',
          paragraphs: ['Your Zana account is suspended for now, so you cannot take new work. If you think this is a mistake, reply to this email and our team will look at it.'],
          audience, tone: 'danger',
        });
      }
    } catch { /* an email problem must never undo a decision */ }
  }

  // ─── MERCHANTS ────────────────────────────────────────────────────────────

  async getMerchants(status?: MerchantStatus) {
    return this.prisma.merchant.findMany({
      where: status ? { status } : {},
      include: { user: true, products: { take: 5 }, _count: { select: { products: true, orders: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  // Previously there was no drill-down at all for merchants — the list
  // was the only view admin ever had, with no way to see their full
  // product catalog, order history, or revenue in one place.
  async getMerchantDetail(merchantId: string) {
    const merchant = await this.prisma.merchant.findUnique({
      where: { id: merchantId },
      include: {
        user: true,
        products: { orderBy: { createdAt: 'desc' } },
        orders: { orderBy: { createdAt: 'desc' }, take: 20, include: { customer: { select: { firstName: true } } } },
      },
    });
    if (!merchant) throw new NotFoundException('Merchant not found');
    const revenue = merchant.orders.reduce((s, o) => s + o.total, 0);
    // Extra fields the admin review page needs: counts, private-file links (expire in 15 min) and the decision history.
    const [orderCount, deliveries, reviews, history] = await Promise.all([
      this.prisma.order.count({ where: { merchantId } }),
      this.prisma.delivery.count({ where: { merchantId } }),
      this.prisma.review.count({ where: { merchantId } }),
      this.prisma.auditLog.findMany({ where: { entityType: 'MERCHANT', entityId: merchantId }, orderBy: { createdAt: 'desc' }, take: 20 }),
    ]);
    const link = (ref?: string | null) => {
      if (!ref) return null;
      if (/^https?:\/\//i.test(ref)) return ref;
      try { return this.storage.signedUrl(ref, 900); } catch { return null; }
    };
    return {
      ...merchant,
      revenue,
      orderCount,
      _count: { products: merchant.products.length, orders: orderCount, deliveries, reviews },
      businessCertificateViewUrl: link(merchant.businessCertificateUrl),
      businessPremisesPhotoViewUrl: link(merchant.businessPremisesPhotoKey),
      // The file may be attached even when no signed link can be made; the admin app then reads it through the file routes below.
      businessCertificateAttached: Boolean(merchant.businessCertificateUrl),
      businessPremisesPhotoAttached: Boolean(merchant.businessPremisesPhotoKey),
      reviewHistory: history,
    };
  }

  /** Admin-only: a merchant's private document (certificate or premises photo), read from storage; each view is logged. */
  async readMerchantFile(merchantId: string, kind: 'certificate' | 'premises', actorId: string) {
    const merchant = await this.prisma.merchant.findUnique({ where: { id: merchantId }, select: { id: true, businessCertificateUrl: true, businessPremisesPhotoKey: true } });
    const ref = kind === 'certificate' ? merchant?.businessCertificateUrl : merchant?.businessPremisesPhotoKey;
    if (!ref) throw new NotFoundException('File not found.');
    await this.prisma.auditLog.create({ data: { actorId, action: 'MERCHANT_DOCUMENT_VIEWED', entityType: 'MERCHANT', entityId: merchantId, metadataJson: JSON.stringify({ kind }) } });
    return this.storage.readPrivate(ref);
  }

  async approveMerchant(merchantId: string, actorId?: string) {
    const before = await this.prisma.merchant.findUnique({ where: { id: merchantId }, select: { status: true } });
    const updated = await this.prisma.merchant.update({ where: { id: merchantId }, data: { status: 'APPROVED' } });
    void this.decisionMail('merchant', merchantId, 'APPROVED');
    await this.prisma.auditLog.create({ data: { actorId: actorId ?? null, action: 'MERCHANT_APPROVED', entityType: 'MERCHANT', entityId: merchantId, beforeJson: JSON.stringify({ status: before?.status }), afterJson: JSON.stringify({ status: 'APPROVED' }) } }).catch(() => undefined);
    return updated;
  }

  async suspendMerchant(merchantId: string, actorId?: string) {
    const before = await this.prisma.merchant.findUnique({ where: { id: merchantId }, select: { status: true } });
    const updated = await this.prisma.merchant.update({ where: { id: merchantId }, data: { status: 'SUSPENDED' } });
    void this.decisionMail('merchant', merchantId, 'SUSPENDED');
    await this.prisma.auditLog.create({ data: { actorId: actorId ?? null, action: 'MERCHANT_SUSPENDED', entityType: 'MERCHANT', entityId: merchantId, beforeJson: JSON.stringify({ status: before?.status }), afterJson: JSON.stringify({ status: 'SUSPENDED' }) } }).catch(() => undefined);
    return updated;
  }

  // Admin "Reject application" on the merchant review page. The reason is
  // kept in the audit log (the Merchant model has no reason column) and is
  // returned by getMerchantRejection for the review screen.
  async rejectMerchant(merchantId: string, reason: string, actorId: string) {
    const clean = String(reason ?? '').trim();
    if (clean.length < 5) throw new BadRequestException('REJECTION_REASON_REQUIRED');
    if (clean.length > 1000) throw new BadRequestException('REJECTION_REASON_TOO_LONG');
    const merchant = await this.prisma.merchant.findUnique({ where: { id: merchantId } });
    if (!merchant) throw new NotFoundException('MERCHANT_NOT_FOUND');
    if (merchant.status === 'APPROVED') throw new BadRequestException('APPROVED_MERCHANT_CANNOT_BE_REJECTED_SUSPEND_INSTEAD');
    const updated = await this.prisma.merchant.update({ where: { id: merchantId }, data: { status: 'REJECTED' } });
    void this.decisionMail('merchant', merchantId, 'REJECTED', clean);
    await this.prisma.auditLog.create({
      data: {
        actorId, action: 'MERCHANT_REJECTED', entityType: 'MERCHANT', entityId: merchantId,
        beforeJson: JSON.stringify({ status: merchant.status }),
        afterJson: JSON.stringify({ status: 'REJECTED', reason: clean, at: new Date().toISOString() }),
      },
    });
    return updated;
  }

  // Creates (or resets) the three standard test accounts used for QA:
  // customer@zanaride.rw, driver@zanaride.rw, merchant@zanaride.rw.
  // Idempotent: running it again only resets the password and roles.
  async createTestAccounts(password: string, actorId: string) {
    const pw = String(password ?? '');
    if (pw.length < 8) throw new BadRequestException('TEST_PASSWORD_MIN_8_CHARACTERS');
    const hash = await bcrypt.hash(pw, 10);
    const specs = [
      { key: 'customer', email: 'customer@zanaride.rw', phone: '+250700000101', role: UserRole.CUSTOMER, firstName: 'Test', lastName: 'Customer' },
      { key: 'driver', email: 'driver@zanaride.rw', phone: '+250700000102', role: UserRole.DRIVER, firstName: 'Test', lastName: 'Driver' },
      { key: 'merchant', email: 'merchant@zanaride.rw', phone: '+250700000103', role: UserRole.MERCHANT, firstName: 'Test', lastName: 'Merchant' },
    ];
    const accounts: Record<string, { id: string; email: string; phone: string; role: string; existed: boolean }> = {};
    for (const spec of specs) {
      const byEmail = await this.prisma.user.findUnique({ where: { email: spec.email } });
      const byPhone = await this.prisma.user.findUnique({ where: { phone: spec.phone } });
      if (byPhone && (!byEmail || byPhone.id !== byEmail.id)) {
        throw new BadRequestException(`TEST_PHONE_IN_USE_${spec.key.toUpperCase()}`);
      }
      if (byEmail && [UserRole.ADMIN, UserRole.STAFF].includes(byEmail.role as any)) {
        throw new BadRequestException(`TEST_EMAIL_BELONGS_TO_STAFF_${spec.key.toUpperCase()}`);
      }
      const user = byEmail
        ? await this.prisma.user.update({ where: { id: byEmail.id }, data: { password: hash, role: spec.role, status: UserStatus.ACTIVE, phoneVerified: true, mustChangePassword: false } })
        : await this.prisma.user.create({
            data: {
              email: spec.email, phone: spec.phone, password: hash, role: spec.role, firstName: spec.firstName, lastName: spec.lastName,
              phoneVerified: true, status: UserStatus.ACTIVE, wallet: { create: { balance: 0 } },
            },
          });
      const wallet = await this.prisma.wallet.findUnique({ where: { userId: user.id } });
      if (!wallet) await this.prisma.wallet.create({ data: { userId: user.id, balance: 0 } });
      if (spec.role === UserRole.DRIVER) {
        await this.prisma.driver.upsert({
          where: { userId: user.id },
          create: { userId: user.id, vehicle: 'Test motorbike', plate: 'TEST-001', serviceType: 'BIKE', approvalStatus: DriverApprovalStatus.APPROVED },
          update: { approvalStatus: DriverApprovalStatus.APPROVED },
        });
      }
      if (spec.role === UserRole.MERCHANT) {
        await this.prisma.merchant.upsert({
          where: { userId: user.id },
          create: { userId: user.id, businessName: 'Zana Test Shop', status: MerchantStatus.APPROVED },
          update: { status: MerchantStatus.APPROVED },
        });
      }
      accounts[spec.key] = { id: user.id, email: spec.email, phone: spec.phone, role: spec.role, existed: Boolean(byEmail) };
    }
    await this.prisma.auditLog.create({
      data: { actorId, action: 'TEST_ACCOUNTS_CREATED', entityType: 'USER', entityId: 'test-accounts', afterJson: JSON.stringify({ emails: specs.map(s => s.email), at: new Date().toISOString() }) },
    });
    return { created: true, accounts };
  }

  // ─── PRODUCTS ─────────────────────────────────────────────────────────────

  async getMediaLibrary() {
    const [products, markets, merchants, deliveries, documents] = await Promise.all([
      this.prisma.product.findMany({ where: { imageUrl: { not: null } }, select: { id: true, name: true, imageUrl: true, createdAt: true, merchant: { select: { businessName: true } } }, orderBy: { createdAt: 'desc' }, take: 300 }),
      this.prisma.market.findMany({ where: { OR: [{ imageUrl: { not: null } }, { coverUrl: { not: null } }] }, select: { id: true, name: true, imageUrl: true, coverUrl: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 200 }),
      this.prisma.merchant.findMany({ where: { OR: [{ logoUrl: { not: null } }, { coverUrl: { not: null } }] }, select: { id: true, businessName: true, logoUrl: true, coverUrl: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 200 }),
      this.prisma.delivery.findMany({ where: { OR: [{ imageUrl: { not: null } }, { pickupPhotoUrl: { not: null } }, { dropoffPhotoUrl: { not: null } }] }, select: { id: true, itemDescription: true, imageUrl: true, pickupPhotoUrl: true, dropoffPhotoUrl: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 300 }),
      this.prisma.driverDocument.findMany({ where: { fileUrl: { not: null }, NOT: { fileUrl: { startsWith: 'private:' } } }, select: { id: true, label: true, fileUrl: true, createdAt: true, driver: { select: { user: { select: { firstName: true, lastName: true, phone: true } } } } }, orderBy: { createdAt: 'desc' }, take: 300 }),
    ]);
    const media: any[] = [];
    for (const p of products) if (p.imageUrl) media.push({ id: 'product:' + p.id, url: p.imageUrl, type: 'product', title: p.name, owner: p.merchant?.businessName ?? 'Product', createdAt: p.createdAt });
    for (const m of markets) {
      if (m.imageUrl) media.push({ id: 'market:' + m.id + ':image', url: m.imageUrl, type: 'market', title: m.name, owner: 'Market', createdAt: m.createdAt });
      if (m.coverUrl) media.push({ id: 'market:' + m.id + ':cover', url: m.coverUrl, type: 'market-cover', title: m.name, owner: 'Market', createdAt: m.createdAt });
    }
    for (const m of merchants) {
      if (m.logoUrl) media.push({ id: 'merchant:' + m.id + ':logo', url: m.logoUrl, type: 'merchant-logo', title: m.businessName, owner: 'Merchant', createdAt: m.createdAt });
      if (m.coverUrl) media.push({ id: 'merchant:' + m.id + ':cover', url: m.coverUrl, type: 'merchant-cover', title: m.businessName, owner: 'Merchant', createdAt: m.createdAt });
    }
    for (const d of deliveries) {
      if (d.imageUrl) media.push({ id: 'delivery:' + d.id + ':package', url: d.imageUrl, type: 'delivery-package', title: d.itemDescription, owner: 'Delivery', createdAt: d.createdAt });
      if (d.pickupPhotoUrl) media.push({ id: 'delivery:' + d.id + ':pickup', url: d.pickupPhotoUrl, type: 'delivery-pickup', title: d.itemDescription, owner: 'Delivery', createdAt: d.createdAt });
      if (d.dropoffPhotoUrl) media.push({ id: 'delivery:' + d.id + ':dropoff', url: d.dropoffPhotoUrl, type: 'delivery-dropoff', title: d.itemDescription, owner: 'Delivery', createdAt: d.createdAt });
    }
    for (const d of documents) if (d.fileUrl) media.push({ id: 'document:' + d.id, url: d.fileUrl, type: 'driver-document', title: d.label, owner: [d.driver.user.firstName, d.driver.user.lastName].filter(Boolean).join(' ') || d.driver.user.phone, createdAt: d.createdAt });
    return media.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  async getProducts(status?: ProductStatus) {
    return this.prisma.product.findMany({
      where: status ? { status, merchantId: { not: null } } : { merchantId: { not: null } },
      include: { merchant: { include: { user: true } } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async reviewProduct(productId: string, status: 'APPROVED' | 'REJECTED', adminNote?: string) {
    return this.prisma.product.update({
      where: { id: productId },
      data: { status, adminNote },
    });
  }

  // ─── RIDES ────────────────────────────────────────────────────────────────

  async getTrips() {
    return this.prisma.trip.findMany({
      include: { customer: true, driver: { include: { user: true } } },
      orderBy: { requestedAt: 'desc' },
      take: 100,
    });
  }

  // ─── DELIVERIES ───────────────────────────────────────────────────────────

  async getDeliveries() {
    return this.prisma.delivery.findMany({
      include: {
        customer: true,
        merchant: { include: { user: true } },
        driver: { include: { user: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  // ─── MARKETS ──────────────────────────────────────────────────────────────

  async getMarkets() {
    return this.prisma.market.findMany({
      include: { agents: { include: { user: true } }, products: { orderBy: { createdAt: 'desc' } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getMarketDashboard(marketId: string) {
    const market = await this.prisma.market.findUnique({
      where: { id: marketId },
      include: {
        agents: { include: { user: { select: { id: true, firstName: true, lastName: true, phone: true } } } },
        _count: { select: { products: true, orders: true } },
      },
    });
    if (!market) throw new NotFoundException('Market not found');
    const startOfDay = new Date(); startOfDay.setHours(0, 0, 0, 0);
    const orders = await this.prisma.order.findMany({
      where: { marketId },
      select: { id: true, agentId: true, status: true, total: true, deliveryFee: true, createdAt: true, items: { select: { quantity: true, status: true } } },
      orderBy: { createdAt: 'desc' }, take: 500,
    });
    const activeStatuses = ['PENDING', 'CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY'];
    const processingStatuses = ['CONFIRMED', 'PREPARING'];
    const activeOrders = orders.filter(o => activeStatuses.includes(o.status));
    const processingOrders = orders.filter(o => processingStatuses.includes(o.status));
    const deliveredToday = orders.filter(o => o.status === 'DELIVERED' && new Date(o.createdAt) >= startOfDay);
    const cancelledToday = orders.filter(o => o.status === 'CANCELLED' && new Date(o.createdAt) >= startOfDay);
    const todayOrders = orders.filter(o => new Date(o.createdAt) >= startOfDay);
    const activeAgentIds = new Set(activeOrders.map(o => o.agentId).filter(Boolean) as string[]);
    const shoppingAgentIds = new Set(processingOrders.map(o => o.agentId).filter(Boolean) as string[]);
    const totalItems = orders.reduce((sum, o) => sum + o.items.reduce((s, i) => s + i.quantity, 0), 0);
    const processingItems = processingOrders.reduce((sum, o) => sum + o.items.reduce((s, i) => s + i.quantity, 0), 0);
    return {
      market: { id: market.id, name: market.name, description: market.description, address: market.address, lat: market.lat, lng: market.lng, pickupContactName: market.pickupContactName, pickupPhone: market.pickupPhone, prepMinutes: market.prepMinutes, active: market.active },
      metrics: {
        totalAgents: market.agents.length, activeAgents: market.agents.filter(a => a.active).length,
        agentsWithActiveOrders: activeAgentIds.size, agentsShopping: shoppingAgentIds.size,
        totalProducts: market._count.products, totalOrders: market._count.orders, ordersToday: todayOrders.length,
        activeOrders: activeOrders.length, processingOrders: processingOrders.length,
        readyForPickup: orders.filter(o => o.status === 'READY_FOR_PICKUP').length,
        outForDelivery: orders.filter(o => o.status === 'OUT_FOR_DELIVERY').length,
        deliveredToday: deliveredToday.length, cancelledToday: cancelledToday.length,
        totalItems, processingItems,
      },
      agents: market.agents.map(a => ({ id: a.id, userId: a.userId, firstName: a.user.firstName, lastName: a.user.lastName, phone: a.user.phone, active: a.active, working: activeAgentIds.has(a.id), shopping: shoppingAgentIds.has(a.id) })),
      recentOrders: orders.slice(0, 25),
    };
  }

  async createMarket(data: { name: string; description?: string; address: string; lat: number; lng: number; pickupContactName?: string; pickupPhone: string; imageUrl?: string }) {
    if (!data.pickupPhone?.trim()) throw new BadRequestException('PICKUP_PHONE_REQUIRED');
    return this.prisma.market.create({ data });
  }

  async updateMarket(id: string, data: Partial<{ name: string; description: string; address: string; lat: number; lng: number; pickupContactName: string; pickupPhone: string; active: boolean }>) {
    if (data.pickupPhone !== undefined && !data.pickupPhone?.trim()) throw new BadRequestException('PICKUP_PHONE_REQUIRED');
    return this.prisma.market.update({ where: { id }, data });
  }

  async deactivateMarket(id: string) {
    const market = await this.prisma.market.findUnique({ where: { id } });
    if (!market) throw new NotFoundException('Market not found');
    return this.prisma.market.update({ where: { id }, data: { active: false } });
  }

  // Previously the only way to list a market item at all was through an
  // agent's own app — admin had no upload path of their own for market
  // inventory, despite already having one for merchant products.
  async addMarketProduct(marketId: string, data: { name: string; description?: string; referenceCost: number; imageBase64?: string; stock?: number; available?: boolean }) {
    const market = await this.prisma.market.findUnique({ where: { id: marketId } });
    if (!market) throw new NotFoundException('Market not found');
    const config = await this.prisma.marketPriceConfig.findFirst();
    const markupPercent = config?.markupPercent ?? 20;
    const referenceCost = Number(data.referenceCost);
    if (!Number.isInteger(referenceCost) || referenceCost <= 0) throw new BadRequestException('INVALID_MARKET_REFERENCE_COST');
    const expectedPrice = Math.round(referenceCost * (1 + markupPercent / 100));
    let imageUrl: string | undefined;
    if (data.imageBase64) {
      try { const uploaded = await this.storage.uploadImage(data.imageBase64, 'market-products'); if (uploaded) imageUrl = uploaded; }
      catch (e: any) { console.error('[ADMIN] Market product image upload failed:', e?.message); }
    }
    return this.prisma.product.create({
      data: { marketId, name: data.name.trim(), description: data.description?.trim(), price: expectedPrice, referenceCost, category: 'GOODS', imageUrl, stock: data.stock ?? 0, status: 'APPROVED', available: data.available ?? true } as any,
    });
  }

  async updateMarketProduct(marketId: string, productId: string, data: { name?: string; description?: string; referenceCost?: number; imageBase64?: string; stock?: number; available?: boolean }) {
    const product = await this.prisma.product.findFirst({ where: { id: productId, marketId, category: 'GOODS' } });
    if (!product) throw new NotFoundException('Market product not found');
    const config = await this.prisma.marketPriceConfig.findFirst();
    const markupPercent = config?.markupPercent ?? 20;
    const nextReference = data.referenceCost ?? product.referenceCost;
    if (!Number.isInteger(Number(nextReference)) || Number(nextReference) <= 0) throw new BadRequestException('INVALID_MARKET_REFERENCE_COST');
    const update: any = { referenceCost: Number(nextReference), price: Math.round(Number(nextReference) * (1 + markupPercent / 100)) };
    if (data.name !== undefined) update.name = data.name.trim();
    if (data.description !== undefined) update.description = data.description.trim();
    if (data.stock !== undefined) {
      if (!Number.isInteger(Number(data.stock)) || Number(data.stock) < 0) throw new BadRequestException('INVALID_STOCK');
      update.stock = Number(data.stock);
    }
    if (data.available !== undefined) update.available = Boolean(data.available);
    if (data.imageBase64) {
      try { const uploaded = await this.storage.uploadImage(data.imageBase64, 'market-products'); if (uploaded) update.imageUrl = uploaded; }
      catch (e: any) { console.error('[ADMIN] Market product image upload failed:', e?.message); }
    }
    return this.prisma.product.update({ where: { id: productId }, data: update });
  }

  async disableMarketProduct(marketId: string, productId: string) {
    const product = await this.prisma.product.findFirst({ where: { id: productId, marketId, category: 'GOODS' } });
    if (!product) throw new NotFoundException('Market product not found');
    return this.prisma.product.update({ where: { id: productId }, data: { available: false, status: 'DISABLED' } as any });
  }

  // ─── AGENTS ───────────────────────────────────────────────────────────────

  async getAgents() {
    return this.prisma.agent.findMany({
      include: { user: true, market: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  // Previously there was no drill-down at all for agents — the list was
  // the only view admin ever had. order.agentId is a plain string, not
  // a Prisma relation (it stores the Agent model's own id), so this
  // needs a direct query rather than an include.
  async getAgentDetail(agentId: string) {
    const agent = await this.prisma.agent.findUnique({
      where: { id: agentId },
      include: { user: true, market: { include: { products: true } } },
    });
    if (!agent) throw new NotFoundException('Agent not found');
    const orders = await this.prisma.order.findMany({
      where: { agentId },
      orderBy: { createdAt: 'desc' },
      take: 20,
      include: { customer: { select: { firstName: true } } },
    });
    const revenue = orders.reduce((s, o) => s + o.total, 0);
    return { ...agent, orders, revenue };
  }

  async createAgent(data: { phone: string; firstName: string; lastName: string; email?: string; password: string; marketId?: string }) {
    const byPhone = await this.prisma.user.findUnique({ where: { phone: data.phone } });
    if (byPhone) throw new BadRequestException('A user with that phone number already exists');

    // Email is unique across every account, so an address already used by an
    // admin, driver or customer cannot be reused for an agent.
    const email = data.email?.trim() || undefined;
    if (email) {
      const byEmail = await this.prisma.user.findUnique({ where: { email } });
      if (byEmail) {
        throw new BadRequestException(`${email} is already used by another account`);
      }
    }

    if (!data.password || data.password.length < 6) {
      throw new BadRequestException('Password must be at least 6 characters');
    }

    const passwordHash = await bcrypt.hash(data.password, 10);
    return this.prisma.user.create({
      data: {
        phone: data.phone,
        firstName: data.firstName,
        lastName: data.lastName,
        email,
        password: passwordHash,
        role: UserRole.AGENT,
        wallet: { create: { balance: 0 } },
        agent: {
          create: {
            marketId: data.marketId ?? null,
            active: true,
          },
        },
      },
      include: { agent: true },
    });
  }

  async assignAgentToMarket(agentId: string, marketId: string) {
    return this.prisma.agent.update({ where: { id: agentId }, data: { marketId } });
  }

  async toggleAgent(agentId: string, active: boolean) {
    return this.prisma.agent.update({ where: { id: agentId }, data: { active } });
  }

  // ─── FARE CONFIG ──────────────────────────────────────────────────────────

  async getFares() {
    return this.prisma.fareConfig.findMany();
  }

  async updateFare(
    serviceType: string,
    data: Partial<{
      base: number;
      perKm: number;
      minimum: number;
      bookingFee: number;
      commissionRate: number;
      freeWaitingMinutes: number;
      waitingPerMinute: number;
    }>,
    actorId?: string,
  ) {
    const current = await this.prisma.fareConfig.findUnique({
      where: { serviceType: serviceType as any },
    });
    if (!current) throw new NotFoundException('Fare configuration not found');

    const numeric = Object.entries(data).filter(([, value]) => value !== undefined)
      .reduce((out, [key, value]) => ({ ...out, [key]: Number(value) }), {} as Record<string, number>);

    for (const [key, value] of Object.entries(numeric)) {
      if (!Number.isFinite(value)) throw new BadRequestException(`Invalid fare value: ${key}`);
    }
    if (numeric.commissionRate !== undefined && (numeric.commissionRate < 0 || numeric.commissionRate > 100)) {
      throw new BadRequestException('Commission rate must be between 0 and 100');
    }
    if (numeric.freeWaitingMinutes !== undefined && (numeric.freeWaitingMinutes < 0 || !Number.isInteger(numeric.freeWaitingMinutes))) {
      throw new BadRequestException('Free waiting time must be a whole number of minutes');
    }
    if (numeric.waitingPerMinute !== undefined && (numeric.waitingPerMinute < 0 || !Number.isInteger(numeric.waitingPerMinute))) {
      throw new BadRequestException('Waiting charge must be a whole number of RWF per minute');
    }

    const updated = await this.prisma.fareConfig.update({
      where: { serviceType: serviceType as any },
      data: numeric,
    });

    await this.prisma.auditLog.create({
      data: {
        actorId,
        action: 'FARE_CONFIG_UPDATED',
        entityType: 'FareConfig',
        entityId: current.id,
        beforeJson: JSON.stringify(current),
        afterJson: JSON.stringify(updated),
        metadataJson: JSON.stringify({ serviceType }),
      },
    }).catch(() => {});

    return updated;
  }

  async getOrders() {
    // Was already correctly returning both merchant and market orders —
    // no where-clause was ever excluding market orders. The actual gap
    // was narrower: market orders came back with nothing to identify
    // them by, since the market relation itself was never fetched, only
    // merchant. The agent who handled it is left as the plain agentId
    // scalar rather than a fetched relation, since Order has no direct
    // agent relation defined in the schema — just the raw ID.
    return this.prisma.order.findMany({
      include: {
        customer: true,
        merchant: true,
        market: true,
        items: { include: { product: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  // Previously there was no drill-down at all for a single order — the
  // list row was the only view, with no delivery link, no timestamps
  // beyond creation, and the handling agent's name never resolved.
  async getOrderDetail(orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        customer: true,
        merchant: { include: { user: true } },
        market: true,
        items: { include: { product: true } },
        delivery: { include: { driver: { include: { user: true } } } },
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    let agentName: string | null = null;
    if ((order as any).agentId) {
      const agent = await this.prisma.agent.findUnique({ where: { id: (order as any).agentId }, include: { user: true } });
      agentName = agent?.user ? `${agent.user.firstName} ${agent.user.lastName}` : null;
    }
    return { ...order, agentName };
  }

  async generateMerchantInvite(adminId: string) {
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days
    return this.prisma.merchantInvite.create({
      data: { createdBy: adminId, expiresAt },
    });
  }

  async getMerchantInvites() {
    return this.prisma.merchantInvite.findMany({ orderBy: { createdAt: 'desc' }, take: 20 });
  }


  async deleteProduct(productId: string) {
    return this.prisma.product.delete({ where: { id: productId } });
  }

  async getExpenses() {
    return this.prisma.expense.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
  }

  async addExpense(data: { title?: string; description?: string; amount: number; category: string }) {
    return this.prisma.expense.create({
      data: {
        title: data.title ?? data.description ?? 'Expense',
        description: data.description,
        amount: data.amount,
        category: data.category,
      } as any,
    });
  }

  async deleteExpense(id: string) {
    return this.prisma.expense.delete({ where: { id } });
  }

  // Live-testing only: overrides a specific driver's reported GPS with
  // fixed coordinates, so testers in another country (or anyone) can
  // use the real app normally while ride matching sees a controlled
  // Kigali-area position instead of their actual location. Off (null)
  // by default for every driver — this never affects a real account
  // unless explicitly set here.
  async setDriverTestLocation(driverId: string, lat: number | null, lng: number | null) {
    if ((lat === null) !== (lng === null)) throw new BadRequestException('TEST_LOCATION_LAT_LNG_REQUIRED');
    const updated = await this.prisma.driver.update({ where: { id: driverId }, data: { testOverrideLat: lat, testOverrideLng: lng } });
    if (lat !== null && lng !== null) await this.driversService.updateLocation(driverId, lat, lng);
    return updated;
  }

  async listDriverTestLocations() {
    return this.prisma.driver.findMany({
      where: { testOverrideLat: { not: null } },
      select: {
        id: true, vehicle: true, plate: true,
        testOverrideLat: true, testOverrideLng: true,
        user: { select: { firstName: true, lastName: true, phone: true } },
      },
    });
  }

  // DANGEROUS — touches every driver account at once, not a single
  // one like the methods above. Always clears every existing override
  // first, so each run starts from a clean slate rather than layering
  // on top of whatever was set before — the point is a fresh, known
  // cluster for the test that's about to run, not an accumulation of
  // however many individual overrides happened to exist already.
  async scatterAllDriverTestLocations(centerLat: number, centerLng: number, radiusMeters = 500) {
    await this.prisma.driver.updateMany({
      data: { testOverrideLat: null, testOverrideLng: null },
    });

    const drivers = await this.prisma.driver.findMany({ select: { id: true } });
    const metersPerDegreeLat = 111320;
    const metersPerDegreeLng = 111320 * Math.cos((centerLat * Math.PI) / 180);

    for (const d of drivers) {
      // A uniformly-distributed random point inside the circle — sqrt
      // on the radius fraction, not a plain linear scale, so points
      // don't bunch up near the center.
      const angle = Math.random() * 2 * Math.PI;
      const r = radiusMeters * Math.sqrt(Math.random());
      const dLat = (r * Math.sin(angle)) / metersPerDegreeLat;
      const dLng = (r * Math.cos(angle)) / metersPerDegreeLng;
      await this.prisma.driver.update({
        where: { id: d.id },
        data: { testOverrideLat: centerLat + dLat, testOverrideLng: centerLng + dLng },
      });
    }
    return { scattered: drivers.length, centerLat, centerLng, radiusMeters };
  }

  async clearAllDriverTestLocations() {
    const result = await this.prisma.driver.updateMany({
      data: { testOverrideLat: null, testOverrideLng: null },
    });
    return { cleared: result.count };
  }

  // ---- Same set of operations, for customer accounts ----

  async setCustomerTestLocation(userId: string, lat: number | null, lng: number | null) {
    return this.prisma.user.update({
      where: { id: userId },
      data: { testOverrideLat: lat, testOverrideLng: lng },
    });
  }

  async listCustomerTestLocations() {
    return this.prisma.user.findMany({
      where: { role: 'CUSTOMER' as any, testOverrideLat: { not: null } },
      select: { id: true, firstName: true, lastName: true, phone: true, testOverrideLat: true, testOverrideLng: true },
    });
  }

  // DANGEROUS — touches every customer account at once. See
  // scatterAllDriverTestLocations above for the same pattern.
  async scatterAllCustomerTestLocations(centerLat: number, centerLng: number, radiusMeters = 500) {
    await this.prisma.user.updateMany({
      where: { role: 'CUSTOMER' as any },
      data: { testOverrideLat: null, testOverrideLng: null },
    });

    const customers = await this.prisma.user.findMany({ where: { role: 'CUSTOMER' as any }, select: { id: true } });
    const metersPerDegreeLat = 111320;
    const metersPerDegreeLng = 111320 * Math.cos((centerLat * Math.PI) / 180);

    for (const c of customers) {
      const angle = Math.random() * 2 * Math.PI;
      const r = radiusMeters * Math.sqrt(Math.random());
      const dLat = (r * Math.sin(angle)) / metersPerDegreeLat;
      const dLng = (r * Math.cos(angle)) / metersPerDegreeLng;
      await this.prisma.user.update({
        where: { id: c.id },
        data: { testOverrideLat: centerLat + dLat, testOverrideLng: centerLng + dLng },
      });
    }
    return { scattered: customers.length, centerLat, centerLng, radiusMeters };
  }

  async clearAllCustomerTestLocations() {
    const result = await this.prisma.user.updateMany({
      where: { role: 'CUSTOMER' as any },
      data: { testOverrideLat: null, testOverrideLng: null },
    });
    return { cleared: result.count };
  }

  // Clears BOTH drivers and customers in one call — "destroy the test
  // session" once a live test wraps up, rather than needing to run
  // the driver and customer clears separately.
  async clearAllTestLocations() {
    const [drivers, customers] = await Promise.all([
      this.prisma.driver.updateMany({ data: { testOverrideLat: null, testOverrideLng: null } }),
      this.prisma.user.updateMany({ where: { role: 'CUSTOMER' as any }, data: { testOverrideLat: null, testOverrideLng: null } }),
    ]);
    return { driversCleared: drivers.count, customersCleared: customers.count };
  }

  async getFinancialReconciliation() {
    const [wallets, pendingWalletTx, negativeWallets, paidOrders, commissionSummary, debtSummary, debtSettlements, merchantSettlements, agentSettlements] = await Promise.all([
      this.prisma.wallet.findMany({
        select: {
          id: true, userId: true, balance: true,
          transactions: { orderBy: { createdAt: 'desc' }, take: 1, select: { balanceAfter: true, createdAt: true } },
        },
      }),
      this.prisma.walletTransaction.findMany({
        where: { status: { not: 'COMPLETED' as any }, createdAt: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
        orderBy: { createdAt: 'asc' }, take: 100,
      }),
      this.prisma.wallet.findMany({ where: { balance: { lt: 0 } }, select: { id: true, userId: true, balance: true } }),
      this.prisma.order.findMany({
        where: { paid: true },
        select: {
          id: true, status: true, total: true, deliveryFee: true, promoDiscount: true, paid: true, paymentMethod: true, momoRef: true,
          createdAt: true, merchantId: true, marketId: true, agentId: true,
          delivery: { select: { id: true, status: true } },
          items: { select: { id: true, productId: true, quantity: true, price: true, status: true, refundedAmount: true, actualPurchasePrice: true } },
          merchantSettlement: { select: { id: true, status: true, merchantNet: true, commissionAmount: true } },
          agentSettlement: { select: { id: true, status: true, agentEarning: true, zanaEarning: true } },
        },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.commission.aggregate({ _count: { _all: true }, _sum: { amount: true, debtCreatedAmount: true, walletCoveredAmount: true } }),
      this.prisma.commissionDebt.aggregate({ _count: { _all: true }, _sum: { amount: true } }),
      this.prisma.debtSettlement.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }),
      this.prisma.merchantSettlement.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }),
      this.prisma.agentSettlement.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }),
    ]);

    const walletMismatches = wallets.filter(w => {
      const latest = w.transactions[0];
      return !latest || Number(w.balance) !== Number(latest.balanceAfter);
    }).map(w => ({
      walletId: w.id, userId: w.userId, walletBalance: w.balance,
      latestTransactionBalance: w.transactions[0]?.balanceAfter ?? null,
      latestTransactionAt: w.transactions[0]?.createdAt ?? null,
    }));

    // Marketplace totals are reconciled from the order's item lifecycle.
    // A refunded/removed item must not be treated as customer revenue a
    // second time. refundedAmount is applied first; REMOVED items with no
    // refund are excluded from the payable item subtotal. This is diagnostic
    // only: it never mutates an order or financial record.
    const orderReconciliation = paidOrders.map(order => {
      let itemGross = 0;
      let refunded = 0;
      let effectiveItems = 0;
      const itemDetails = order.items.map(item => {
        const gross = Math.max(0, Number(item.price) * Number(item.quantity));
        const refund = Math.min(gross, Math.max(0, Number(item.refundedAmount || 0)));
        const removed = item.status === 'REMOVED';
        const effective = removed ? 0 : Math.max(0, gross - refund);
        itemGross += gross;
        refunded += refund;
        effectiveItems += effective;
        return { id: item.id, productId: item.productId, quantity: item.quantity, price: item.price, status: item.status, gross, refundedAmount: refund, effective };
      });
      const recordedTotal = Number(order.total || 0);
      const deliveryNotIncurred =
        !order.delivery ||
        order.delivery.status === 'REQUESTED' ||
        order.delivery.status === 'CANCELLED';
      const allItemsResolved =
        order.items.length > 0 &&
        order.items.every((line: any) => ['REFUNDED', 'REMOVED'].includes(line.status));
      const deliveryFee = Number(order.deliveryFee || 0);
      const deliveryFeeRefundRequired =
        allItemsResolved &&
        deliveryNotIncurred &&
        deliveryFee > 0 &&
        recordedTotal > effectiveItems;
      // The customer was charged items plus delivery, less any promo code.
      const expectedTotal = Math.max(0, effectiveItems + (deliveryFeeRefundRequired ? 0 : deliveryFee) - Number(order.promoDiscount || 0));
      const variance = recordedTotal - expectedTotal;
      const missingMerchantSettlement = !!order.merchantId && !order.merchantSettlement;
      const missingAgentSettlement = !!order.agentId && !order.agentSettlement;
      const settlementComplete = !missingMerchantSettlement && !missingAgentSettlement;
      const totalStatus = variance === 0 ? 'MATCH' : 'MISMATCH';

      return {
        id: order.id,
        status: order.status,
        paymentMethod: order.paymentMethod,
        momoRef: order.momoRef,
        createdAt: order.createdAt,
        merchantId: order.merchantId,
        marketId: order.marketId,
        agentId: order.agentId,
        recordedTotal,
        deliveryFee: Number(order.deliveryFee || 0),
        itemGross,
        refundedAmount: refunded,
        effectiveItemSubtotal: effectiveItems,
        expectedTotal,
        variance,
        deliveryFeeRefundRequired,
        totalStatus,
        settlement: {
          merchant: order.merchantSettlement ? {
            id: order.merchantSettlement.id,
            status: order.merchantSettlement.status,
            net: order.merchantSettlement.merchantNet,
            commission: order.merchantSettlement.commissionAmount,
          } : null,
          agent: order.agentSettlement ? {
            id: order.agentSettlement.id,
            status: order.agentSettlement.status,
            earning: order.agentSettlement.agentEarning,
            zanaEarning: order.agentSettlement.zanaEarning,
          } : null,
          missingMerchant: missingMerchantSettlement,
          missingAgent: missingAgentSettlement,
          complete: settlementComplete,
        },
        accountingStatus: deliveryFeeRefundRequired
          ? 'DELIVERY_FEE_REFUND_REQUIRED'
          : totalStatus === 'MISMATCH'
            ? 'TOTAL_MISMATCH'
            : !settlementComplete
              ? 'SETTLEMENT_MISSING'
              : 'RECONCILED',
        items: itemDetails,
      };
    });

    const paidWithoutSettlement = orderReconciliation.filter(o => !o.settlement.complete);
    const totalMismatches = orderReconciliation.filter(o => o.totalStatus === 'MISMATCH');
    const deliveryFeeRefundRequired = orderReconciliation.filter(o => o.deliveryFeeRefundRequired);

    return {
      generatedAt: new Date().toISOString(),
      wallet: {
        total: wallets.length,
        negative: negativeWallets,
        balanceMismatches: walletMismatches,
        pendingOver24h: pendingWalletTx,
      },
      orders: {
        paidWithoutSettlement,
        totalMismatches,
        reconciliation: orderReconciliation,
        summary: {
          paidOrders: orderReconciliation.length,
          reconciled: orderReconciliation.filter(o => o.accountingStatus === 'RECONCILED').length,
          settlementMissing: paidWithoutSettlement.length,
          totalMismatches: totalMismatches.length,
          deliveryFeeRefundRequired: deliveryFeeRefundRequired.length,
        },
      },
      commissions: commissionSummary,
      commissionDebts: debtSummary,
      debtSettlements,
      merchantSettlements,
      agentSettlements,
      totals: {
        commissionAmount: commissionSummary._sum.amount ?? 0,
        commissionDebtAmount: debtSummary._sum.amount ?? 0,
        debtSettledAmount: debtSettlements.filter((x: any) => x.status === 'SETTLED' || x.status === 'COMPLETED').reduce((s: number, x: any) => s + Number(x.amount || 0), 0),
        merchantNet: merchantSettlements.reduce((s: number, x: any) => s + Number(x.merchantNet || 0), 0),
        merchantCommission: merchantSettlements.reduce((s: number, x: any) => s + Number(x.commissionAmount || 0), 0),
        agentEarnings: agentSettlements.reduce((s: number, x: any) => s + Number(x.agentEarning || 0), 0),
        zanaMarketplaceEarnings: agentSettlements.reduce((s: number, x: any) => s + Number(x.zanaEarning || 0), 0),
      },
    };
  }

  async getStaffSecurity() {
    return this.prisma.staffMember.findMany({
      include: { user: { select: { id: true, phone: true, email: true, status: true, createdAt: true } } },
      orderBy: { name: 'asc' },
    });
  }

  async getAuditLog(limit = 100, action?: string, entityType?: string) {
    const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 500);
    const rows = await this.prisma.auditLog.findMany({
      where: { ...(action ? { action: { contains: action, mode: 'insensitive' } } : {}), ...(entityType ? { entityType } : {}) },
      orderBy: { createdAt: 'desc' }, take: safeLimit,
    });
    const actorIds = [...new Set(rows.map(r => r.actorId).filter(Boolean) as string[])];
    const actors = actorIds.length ? await this.prisma.user.findMany({
      where: { id: { in: actorIds } },
      select: { id: true, firstName: true, lastName: true, phone: true, email: true, role: true },
    }) : [];
    const actorById = new Map(actors.map(a => [a.id, a]));
    return rows.map(r => ({ ...r, actor: r.actorId ? actorById.get(r.actorId) || null : null }));
  }

  // ─── CUSTOMER SUPPORT ──────────────────────────────────────────────────

  async getSupportTickets(status?: string, search?: string) {
    const allowedStatuses = ['OPEN', 'IN_PROGRESS', 'WAITING_CUSTOMER', 'ESCALATED', 'RESOLVED', 'CLOSED'];
    const cleanStatus = status && status !== 'ALL' ? status : undefined;
    if (cleanStatus && !allowedStatuses.includes(cleanStatus)) {
      throw new BadRequestException('Invalid support ticket status');
    }
    const q = (search ?? '').trim().slice(0, 120);
    return this.prisma.supportTicket.findMany({
      where: {
        ...(cleanStatus ? { status: cleanStatus } : {}),
        ...(q ? { OR: [
          { ticketNumber: { contains: q, mode: 'insensitive' } },
          { customerName: { contains: q, mode: 'insensitive' } },
          { customerPhone: { contains: q, mode: 'insensitive' } },
          { subject: { contains: q, mode: 'insensitive' } },
          { relatedReference: { contains: q, mode: 'insensitive' } },
        ] } : {}),
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 250,
    });
  }

  async createSupportTicket(body: any, actorId: string) {
    const customerName = String(body?.customerName ?? '').trim().slice(0, 120);
    const subject = String(body?.subject ?? '').trim().slice(0, 180);
    const description = String(body?.description ?? '').trim().slice(0, 5000);
    if (!customerName || !subject || !description) {
      throw new BadRequestException('Customer name, subject and description are required');
    }
    const categories = ['GENERAL', 'RIDE', 'DELIVERY', 'ORDER', 'PAYMENT', 'DRIVER', 'MERCHANT', 'SAFETY', 'ACCOUNT'];
    const priorities = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];
    const relatedTypes = ['RIDE', 'DELIVERY', 'ORDER', 'PAYMENT', 'ACCOUNT', 'OTHER'];
    const category = String(body.category ?? 'GENERAL').toUpperCase();
    const priority = String(body.priority ?? 'NORMAL').toUpperCase();
    const relatedType = body.relatedType ? String(body.relatedType).toUpperCase() : undefined;
    if (!categories.includes(category)) throw new BadRequestException('Invalid support category');
    if (!priorities.includes(priority)) throw new BadRequestException('Invalid support priority');
    if (relatedType && !relatedTypes.includes(relatedType)) throw new BadRequestException('Invalid related record type');

    return this.prisma.supportTicket.create({
      data: {
        customerName,
        customerPhone: body.customerPhone ? String(body.customerPhone).trim().slice(0, 40) : null,
        customerId: body.customerId ? String(body.customerId).slice(0, 80) : null,
        subject,
        description,
        category,
        priority,
        relatedType: relatedType ?? null,
        relatedReference: body.relatedReference ? String(body.relatedReference).trim().slice(0, 160) : null,
        assignedToId: body.assignedToId ? String(body.assignedToId).slice(0, 80) : null,
        createdById: actorId,
        lastUpdatedById: actorId,
      },
    });
  }

  async updateSupportTicket(id: string, body: any, actorId: string) {
    const current = await this.prisma.supportTicket.findUnique({ where: { id } });
    if (!current) throw new NotFoundException('Support ticket not found');
    const data: any = { lastUpdatedById: actorId };
    const statuses = ['OPEN', 'IN_PROGRESS', 'WAITING_CUSTOMER', 'ESCALATED', 'RESOLVED', 'CLOSED'];
    const priorities = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];
    if (body.status !== undefined) {
      const status = String(body.status).toUpperCase();
      if (!statuses.includes(status)) throw new BadRequestException('Invalid support ticket status');
      data.status = status;
      data.resolvedAt = ['RESOLVED', 'CLOSED'].includes(status) ? (current.resolvedAt ?? new Date()) : null;
    }
    if (body.priority !== undefined) {
      const priority = String(body.priority).toUpperCase();
      if (!priorities.includes(priority)) throw new BadRequestException('Invalid support priority');
      data.priority = priority;
    }
    if (body.assignedToId !== undefined) data.assignedToId = body.assignedToId ? String(body.assignedToId).slice(0, 80) : null;
    if (body.internalNotes !== undefined) data.internalNotes = String(body.internalNotes).trim().slice(0, 5000) || null;
    if (body.resolution !== undefined) data.resolution = String(body.resolution).trim().slice(0, 3000) || null;
    return this.prisma.supportTicket.update({ where: { id }, data });
  }


}
