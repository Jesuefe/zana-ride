import { Body, Controller, Get, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, Roles, RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { ReferralsService } from './referrals.service';

@Controller('referrals')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('CUSTOMER')
export class ReferralsController {
  constructor(private s: ReferralsService) {}
  @Get('me') me(@CurrentUser() u: JwtPayload) { return this.s.mine(u.sub); }
  @Post('apply') apply(@CurrentUser() u: JwtPayload, @Body() b: { code?: string }) { return this.s.apply(u.sub, b?.code ?? ''); }
}

@Controller('admin/referrals')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminReferralsController {
  constructor(private s: ReferralsService) {}
  @Get() list(@CurrentUser() u: JwtPayload, @Query('status') st?: string) { return this.s.adminList(u, st); }
  @Put('config') setConfig(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.s.setConfig(u, b); }
  @Post(':id/decide') decide(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { decision?: string }) { return this.s.decide(u, id, b?.decision ?? ''); }
}
