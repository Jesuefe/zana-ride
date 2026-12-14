import { BadRequestException, Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, RolesGuard, Roles } from '../auth/roles.guard';
import { MerchantService } from './merchant.service';
import { OrdersService } from './orders.service';

// ADMIN only. One merchant at a glance, plus the actions support needs on their orders.
@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminMerchantController {
  constructor(private merchants: MerchantService, private orders: OrdersService) {}

  @Get('merchants/:id/workspace')
  workspace(@Param('id') id: string) { return this.merchants.adminWorkspace(id); }

  @Post('orders/:id/cancel')
  cancel(@Param('id') id: string, @Body() b: { reason?: string }) {
    const reason = String(b?.reason ?? '').trim();
    if (reason.length < 3) throw new BadRequestException('REASON_REQUIRED');
    return this.orders.cancelOrder(id, reason, 'ADMIN');
  }

  @Post('orders/:id/nudge')
  nudge(@Param('id') id: string) { return this.orders.nudgeMerchantAboutOrder(id); }
}
