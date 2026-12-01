import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, RolesGuard, Roles } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { DriverMarketService } from './driver-market.service';

@Controller('driver-market')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('DRIVER')
export class DriverMarketController {
  constructor(private svc: DriverMarketService) {}

  @Get('runs/:deliveryId')
  run(@CurrentUser() u: JwtPayload, @Param('deliveryId') id: string) { return this.svc.getRun(u.sub, id); }

  @Post('runs/:deliveryId/items/:itemId/unavailable')
  unavailable(@CurrentUser() u: JwtPayload, @Param('deliveryId') id: string, @Param('itemId') itemId: string) { return this.svc.markUnavailable(u.sub, id, itemId); }

  @Post('runs/:deliveryId/float/withdraw')
  withdraw(@CurrentUser() u: JwtPayload, @Param('deliveryId') id: string) { return this.svc.withdrawFloat(u.sub, id); }

  @Post('runs/:deliveryId/float/reconcile')
  reconcile(@CurrentUser() u: JwtPayload, @Param('deliveryId') id: string, @Body() b: { actualSpend: number; actualPrices?: Record<string, number> }) {
    return this.svc.reconcile(u.sub, id, Number(b.actualSpend), b.actualPrices);
  }

  @Get('earnings')
  earnings(@CurrentUser() u: JwtPayload) { return this.svc.earnings(u.sub); }
}
