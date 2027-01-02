import { Controller, Get, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, RolesGuard, Roles } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { StaffAlertsService } from './staff-alerts.service';

@Controller('admin/alerts')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'STAFF')
export class AlertsController {
  constructor(private readonly alerts: StaffAlertsService) {}
  @Get() list(@CurrentUser() u: JwtPayload) { return this.alerts.list({ sub: u.sub, role: (u as any).role }); }
  @Post('read') read(@CurrentUser() u: JwtPayload) { return this.alerts.markRead(u); }
}
