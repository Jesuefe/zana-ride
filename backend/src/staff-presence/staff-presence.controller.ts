import { Body, Controller, Get, Header, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, RolesGuard, Roles } from '../auth/roles.guard';
import { StaffPresenceService } from './staff-presence.service';

// Not under /admin: the service decides who may see whose data (yourself, or HR and admin).
@Controller('staff-presence')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'STAFF')
export class StaffPresenceController {
  constructor(private readonly svc: StaffPresenceService) {}
  @Post('clock-in') clockIn(@Req() r: any) { return this.svc.clockIn(r.user); }
  @Post('clock-out') clockOut(@Req() r: any) { return this.svc.clockOut(r.user); }
  @Get('week') week(@Req() r: any, @Query('userId') u?: string, @Query('day') d?: string) { return this.svc.week(r.user, u, d); }
  @Post('checkin') checkin(@Req() r: any, @Body() b: any) { return this.svc.checkin(r.user, b); }
  @Get('checkins') checkins(@Req() r: any) { return this.svc.myCheckins(r.user); }
  @Get('live') live(@Req() r: any) { return this.svc.live(r.user); }
  @Get('sessions') sessions(@Req() r: any, @Query('userId') u: string, @Query('day') d?: string) { return this.svc.sessions(r.user, u, d); }
  @Get('summary') summary(@Req() r: any, @Query('day') d?: string) { return this.svc.weekSummary(r.user, d); }
  @Get('alerts') alerts(@Req() r: any) { return this.svc.alerts(r.user); }
  @Get('schedule/:userId') schedule(@Req() r: any, @Param('userId') u: string) { return this.svc.getSchedule(r.user, u); }
  @Put('schedule/:userId') setSchedule(@Req() r: any, @Param('userId') u: string, @Body() b: any) { return this.svc.setSchedule(r.user, u, b ?? {}); }
  @Get('export') @Header('Content-Type', 'text/csv') @Header('Cache-Control', 'no-store') export(@Req() r: any, @Query('userId') u: string, @Query('day') d?: string) { return this.svc.exportWeek(r.user, u, d); }
}
