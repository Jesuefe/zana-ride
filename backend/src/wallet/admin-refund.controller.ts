import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, RolesGuard, Roles } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { TopUpRefundService } from './topup-refund.service';

@Controller('admin/topup-refunds')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminRefundController {
  constructor(private refunds: TopUpRefundService) {}

  @Get()
  list(@Query('status') status?: string) { return this.refunds.adminList(status); }

  @Post(':id/approve')
  approve(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.refunds.approve(u.sub, id); }

  @Post(':id/reject')
  reject(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { note: string }) { return this.refunds.reject(u.sub, id, b?.note); }
}
