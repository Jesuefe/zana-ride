import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, RolesGuard, Roles } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { PrismaService } from '../prisma/prisma.service';
import { FinanceControlService } from '../finance/finance-control.service';

/** What the driver sees: how much he owes Zana from cash jobs and whether cash jobs are open to him. */
@Controller('driver-market')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('DRIVER')
export class DriverCashController {
  constructor(private prisma: PrismaService, private control: FinanceControlService) {}

  @Get('cash-status')
  async status(@CurrentUser() u: JwtPayload) {
    const driver = await this.prisma.driver.findUnique({ where: { userId: u.sub }, select: { id: true } });
    if (!driver) return { outstanding: 0, limit: 0, restricted: false };
    return this.control.cashExposure(driver.id);
  }
}

/** Admin cash controls: global limits live in finance settings; these are per-driver actions and a report. */
@Controller('admin/cash')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminCashController {
  constructor(private prisma: PrismaService, private control: FinanceControlService) {}

  @Get('config')
  config() { return this.control.getConfig(); }

  @Post('config')
  setConfig(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.control.setConfig(u.sub, b ?? {}); }

  @Get('exposure')
  async exposure() {
    const debts = await this.prisma.commissionDebt.findMany({ where: { paidAt: null }, select: { driverId: true, amount: true, settledAmount: true, createdAt: true } });
    const by = new Map<string, { outstanding: number; open: number; oldest: Date }>();
    for (const d of debts) {
      const cur = by.get(d.driverId) ?? { outstanding: 0, open: 0, oldest: d.createdAt };
      cur.outstanding += Math.max(0, d.amount - (d.settledAmount ?? 0)); cur.open += 1;
      if (d.createdAt < cur.oldest) cur.oldest = d.createdAt;
      by.set(d.driverId, cur);
    }
    const drivers = await this.prisma.driver.findMany({ where: { id: { in: [...by.keys()] } }, select: { id: true, cashExposureLimit: true, cashRestricted: true, cashRestrictedReason: true, user: { select: { firstName: true, lastName: true, phone: true } } } });
    const cfg = await this.control.getConfig();
    return drivers.map(d => {
      const e = by.get(d.id)!; const limit = d.cashExposureLimit ?? cfg.cashExposureLimit;
      return { driverId: d.id, name: [d.user.firstName, d.user.lastName].filter(Boolean).join(' '), phone: d.user.phone, outstanding: e.outstanding, openDebts: e.open, oldest: e.oldest, limit, restricted: d.cashRestricted || (limit > 0 && e.outstanding >= limit), manual: d.cashRestricted, reason: d.cashRestrictedReason };
    }).sort((a, b) => b.outstanding - a.outstanding);
  }

  @Post('driver-limit')
  async driverLimit(@CurrentUser() u: JwtPayload, @Body() b: { driverId: string; limit: number | null }) {
    const limit = b.limit == null ? null : Math.max(0, Math.round(Number(b.limit)));
    await this.prisma.driver.update({ where: { id: b.driverId }, data: { cashExposureLimit: limit } });
    await this.control.audit(u.sub, 'DRIVER_CASH_LIMIT_SET', 'Driver', b.driverId, null, { limit });
    return { ok: true, limit };
  }

  @Post('restrict')
  async restrict(@CurrentUser() u: JwtPayload, @Body() b: { driverId: string; restricted: boolean; reason?: string }) {
    await this.prisma.driver.update({ where: { id: b.driverId }, data: { cashRestricted: Boolean(b.restricted), cashRestrictedReason: b.restricted ? (b.reason ?? null) : null } });
    await this.control.audit(u.sub, b.restricted ? 'DRIVER_CASH_RESTRICTED' : 'DRIVER_CASH_REINSTATED', 'Driver', b.driverId, null, { reason: b.reason });
    return { ok: true };
  }
}
