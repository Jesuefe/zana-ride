import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, Roles, RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { OpsFixesService } from './ops-fixes.service';

@Controller('admin/ops-fixes')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'STAFF')
export class OpsFixesController {
  constructor(private fixes: OpsFixesService) {}

  @Post('orders/:id/status')
  orderStatus(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { status: string; reason?: string }) { return this.fixes.orderStatus(u.sub, id, b?.status, b?.reason); }

  @Post('orders/:id/cancel')
  cancelOrder(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { reason?: string }) { return this.fixes.cancelOrder(u.sub, id, b?.reason); }

  @Post('deliveries/:id/status')
  deliveryStatus(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { status: string; reason?: string }) { return this.fixes.deliveryStatus(u.sub, id, b?.status, b?.reason); }

  @Post('deliveries/:id/reassign')
  reassign(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { driverId: string; reason?: string }) { return this.fixes.reassignDelivery(u.sub, id, b?.driverId, b?.reason); }
}
