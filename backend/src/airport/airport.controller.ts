import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, Roles, RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { AirportService } from './airport.service';

/** Riders: pick a driver for a flight, pay, see the appointment. */
@Controller('airport')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('CUSTOMER')
export class AirportController {
  constructor(private s: AirportService) {}
  @Get('drivers') drivers(@Query('startAt') startAt: string) { return this.s.listDrivers(startAt); }
  @Post('bookings') request(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.s.request(u.sub, b ?? {}); }
  @Get('bookings') mine(@CurrentUser() u: JwtPayload) { return this.s.myBookings(u.sub); }
  @Get('bookings/:id') one(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.myBooking(u.sub, id); }
  @Get('bookings/:id/calendar')
  calendar(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.calendarFile(u.sub, id); }
  @Get('bookings/:id/pay-quote') payQuote(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.payQuote(u.sub, id); }
  @Post('bookings/:id/pay') pay(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.s.startPayment(u.sub, id, b ?? {}); }
  @Post('bookings/:id/pay-wallet') payWallet(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.payWithWallet(u.sub, id); }
  @Get('bookings/:id/pay-status') payStatus(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.paymentStatus(u.sub, id); }
  @Post('bookings/:id/cancel') cancel(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.customerCancel(u.sub, id); }
}

/** Airport drivers: the requests they have 30 minutes to answer, and their appointments. */
@Controller('driver/airport')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('DRIVER')
export class DriverAirportController {
  constructor(private s: AirportService) {}
  @Get() home(@CurrentUser() u: JwtPayload) { return this.s.driverHome(u.sub); }
  @Post('open') open(@CurrentUser() u: JwtPayload, @Body() b: { open?: boolean }) { return this.s.setOpen(u.sub, b?.open !== false); }
  @Post('offers/:id/accept') accept(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.accept(u.sub, id); }
  @Post('offers/:id/decline') decline(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.decline(u.sub, id); }
  @Post('bookings/:id/cancel') cancel(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.driverCancel(u.sub, id); }
  @Post('bookings/:id/still-on') stillOn(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.stillOn(u.sub, id); }
  @Post('bookings/:id/complete') complete(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.complete(u.sub, id); }
}

/** Zana staff: who can take airport rides, what is waiting, and the one fixed price. */
@Controller('admin/airport')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'STAFF')
export class AdminAirportController {
  constructor(private s: AirportService) {}
  @Get('waiting') waiting() { return this.s.adminWaiting(); }
  @Get('bookings') bookings(@Query('status') status?: string) { return this.s.adminBookings(status); }
  @Post('bookings/:id/reassign') reassign(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { driverId?: string }) { return this.s.adminReassign(this.s.who(u), id, String(b?.driverId ?? '')); }
  @Get('drivers') drivers() { return this.s.adminDrivers(); }
  @Patch('drivers/:id') setDriver(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { enabled?: boolean }) { return this.s.setAirportDriver(this.s.who(u), id, !!b?.enabled); }
  @Get('config') config() { return this.s.config(); }
  @Patch('config') updateConfig(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.s.updateConfig(this.s.who(u), b ?? {}); }
  @Post('call-log') callLog(@CurrentUser() u: JwtPayload, @Body() b: { kind?: string; id?: string }) { return this.s.logCall(this.s.who(u), String(b?.kind ?? ''), String(b?.id ?? '')); }
}
