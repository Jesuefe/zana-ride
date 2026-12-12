import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, RolesGuard, Roles } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { TopUpRefundService } from './topup-refund.service';
import { PrismaService } from '../prisma/prisma.service';
import { SERVICE_CHARGE_REF } from '../finance/finance-control.service';
import { SERVICE_CHARGE_REFUND_REF } from './service-charge.util';

@Controller('admin/topup-refunds')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminRefundController {
  constructor(private refunds: TopUpRefundService, private prisma: PrismaService) {}

  /** Service charges collected, refunded and kept, for a period (default last 30 days). */
  @Get('service-charges/summary')
  async serviceChargeSummary(@Query('days') days?: string) {
    const d = Math.min(365, Math.max(1, Number(days) || 30));
    const since = new Date(Date.now() - d * 86400000);
    const sum = async (prefix: string) => {
      const r = await this.prisma.walletTransaction.aggregate({ _sum: { amount: true }, _count: true, where: { reference: { startsWith: prefix }, status: 'COMPLETED', createdAt: { gte: since } } });
      return { amount: Math.abs(r._sum.amount ?? 0), count: r._count };
    };
    const collected = await sum(SERVICE_CHARGE_REF);
    const refunded = await sum(SERVICE_CHARGE_REFUND_REF);
    return { days: d, collected, refunded, net: collected.amount - refunded.amount };
  }

  @Get()
  list(@Query('status') status?: string) { return this.refunds.adminList(status); }

  @Post(':id/approve')
  approve(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.refunds.approve(u.sub, id); }

  @Post(':id/reject')
  reject(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { note: string }) { return this.refunds.reject(u.sub, id, b?.note); }
}
