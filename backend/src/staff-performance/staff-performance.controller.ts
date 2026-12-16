import { Body, Controller, Get, Headers, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, Roles, RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { StaffPerformanceService } from './staff-performance.service';

const period = (p?: string) => (['day', 'week', 'month'].includes(String(p)) ? String(p) : 'week');

// Staff reach heartbeat, session-end, notice and my; the rest is for admins (enforced here and in the access rules).
@Controller('admin/performance')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'STAFF')
export class StaffPerformanceController {
  constructor(private s: StaffPerformanceService) {}

  @Post('heartbeat') heartbeat(@CurrentUser() u: JwtPayload, @Headers('user-agent') ua?: string) { return this.s.heartbeat(u.sub, ua); }
  @Post('session-end') sessionEnd(@CurrentUser() u: JwtPayload, @Body() b: { reason?: string }) { return this.s.endSession(u.sub, b?.reason === 'IDLE' ? 'IDLE' : 'LOGOUT'); }
  @Get('notice') notice(@CurrentUser() u: JwtPayload) { return this.s.noticeSeen(u.sub); }
  @Post('notice') ack(@CurrentUser() u: JwtPayload) { return this.s.ackNotice(u.sub); }
  @Get('my') my(@CurrentUser() u: JwtPayload, @Query('period') p?: string, @Query('date') d?: string) { return this.s.mine(u, period(p), d); }

  @Get('rules') rules(@CurrentUser() u: JwtPayload) { return this.s.getRules(u); }
  @Put('rules') setRules(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.s.setRules(u, b); }
  @Get('overview') overview(@CurrentUser() u: JwtPayload, @Query('period') p?: string, @Query('date') d?: string) { return this.s.overview(u, period(p), d); }
  @Get('staff/:userId') detail(@CurrentUser() u: JwtPayload, @Param('userId') id: string, @Query('period') p?: string, @Query('date') d?: string) { return this.s.detail(u, id, period(p), d); }
}
