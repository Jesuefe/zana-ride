import { Body, Controller, Get, Headers, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, Roles, RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { StaffPerformanceService } from './staff-performance.service';
import { ScorecardService } from './scorecard.service';
import { placeFromHeaders } from '../staff-presence/presence.util';

const period = (p?: string) => (['day', 'week', 'month'].includes(String(p)) ? String(p) : 'week');

// Staff reach heartbeat, session-end, notice and my; the rest is for admins (enforced here and in the access rules).
@Controller('admin/performance')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'STAFF')
export class StaffPerformanceController {
  constructor(private s: StaffPerformanceService, private sc: ScorecardService) {}

  @Post('heartbeat') heartbeat(@CurrentUser() u: JwtPayload, @Req() req: any, @Headers('user-agent') ua?: string) { return this.s.heartbeat(u.sub, ua, placeFromHeaders(req?.headers ?? {}, ua)); }
  @Post('session-end') sessionEnd(@CurrentUser() u: JwtPayload, @Body() b: { reason?: string }) { return this.s.endSession(u.sub, b?.reason === 'IDLE' ? 'IDLE' : 'LOGOUT'); }
  @Get('notice') notice(@CurrentUser() u: JwtPayload) { return this.s.noticeSeen(u.sub); }
  @Post('notice') ack(@CurrentUser() u: JwtPayload) { return this.s.ackNotice(u.sub); }
  @Get('my') my(@CurrentUser() u: JwtPayload, @Query('period') p?: string, @Query('date') d?: string) { return this.s.mine(u, period(p), d); }

  @Get('my/disputes') myDisputes(@CurrentUser() u: JwtPayload) { return this.sc.myDisputes(u); }
  @Post('my/disputes') raise(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.sc.raiseDispute(u, b); }

  @Get('gates') gates(@CurrentUser() u: JwtPayload) { return this.sc.getGates(u); }
  @Put('gates') setGates(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.sc.setGates(u, b); }
  @Get('qa/sample') qaSample(@CurrentUser() u: JwtPayload, @Query('agentId') a: string, @Query('date') d?: string) { return this.sc.qaSample(u, a, d); }
  @Get('qa/reviews') qaList(@CurrentUser() u: JwtPayload, @Query('agentId') a: string, @Query('period') p?: string, @Query('date') d?: string) { return this.sc.qaList(u, a, period(p), d); }
  @Post('qa/review') qaReview(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.sc.qaReview(u, b); }
  @Get('disputes') disputes(@CurrentUser() u: JwtPayload, @Query('status') s?: string) { return this.sc.listDisputes(u, s); }
  @Put('disputes/:id') decide(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.sc.decideDispute(u, id, b); }

  @Get('rules') rules(@CurrentUser() u: JwtPayload) { return this.s.getRules(u); }
  @Put('rules') setRules(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.s.setRules(u, b); }
  @Get('overview') overview(@CurrentUser() u: JwtPayload, @Query('period') p?: string, @Query('date') d?: string) { return this.s.overview(u, period(p), d); }
  @Get('staff/:userId') detail(@CurrentUser() u: JwtPayload, @Param('userId') id: string, @Query('period') p?: string, @Query('date') d?: string) { return this.s.detail(u, id, period(p), d); }
}
