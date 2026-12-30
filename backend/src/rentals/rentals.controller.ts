import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, Roles, RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { RentalsService } from './rentals.service';

/** Riders: browse cars, ask for one, pay by mobile money. */
@Controller('rentals')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('CUSTOMER')
export class RentalsController {
  constructor(private s: RentalsService) {}
  @Get('cars') cars(@Query() q: any) { return this.s.browse(q); }
  @Get('cars/:id') car(@Param('id') id: string, @Query() q: any) { return this.s.carDetail(id, q); }
  @Post('bookings') request(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.s.request(u.sub, b ?? {}); }
  @Get('bookings') mine(@CurrentUser() u: JwtPayload) { return this.s.myBookings(u.sub); }
  @Get('bookings/:id') one(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.myBooking(u.sub, id); }
  @Get('bookings/:id/pay-quote') payQuote(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.payQuote(u.sub, id); }
  @Post('bookings/:id/pay') pay(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.s.startPayment(u.sub, id, b ?? {}); }
  @Post('bookings/:id/pay-wallet') payWallet(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.payWithWallet(u.sub, id); }
  @Get('bookings/:id/pay-status') payStatus(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.paymentStatus(u.sub, id); }
  @Post('bookings/:id/cancel') cancel(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.customerCancel(u.sub, id); }
}

/** Rental shops: their fleet, calendar and bookings. */
@Controller('merchant/rentals')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('MERCHANT')
export class MerchantRentalsController {
  constructor(private s: RentalsService) {}
  @Get('summary') summary(@CurrentUser() u: JwtPayload) { return this.s.shopSummary(u.sub); }
  @Get('cars') cars(@CurrentUser() u: JwtPayload) { return this.s.shopCars(u.sub); }
  @Post('cars') add(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.s.addCar(u.sub, b ?? {}); }
  @Patch('cars/:id') update(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.s.updateCar(u.sub, id, b ?? {}); }
  @Post('cars/:id/papers') papers(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { fileBase64: string }) { return this.s.uploadPapers(u.sub, id, b?.fileBase64); }
  @Post('cars/:id/photos') photo(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { imageBase64: string }) { return this.s.uploadPhoto(u.sub, id, b?.imageBase64); }
  @Get('cars/:id/calendar') calendar(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Query('month') month: string) { return this.s.calendar(u.sub, id, month); }
  @Post('cars/:id/blocks') block(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.s.addBlock(u.sub, id, b ?? {}); }
  @Delete('cars/:id/blocks/:blockId') unblock(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Param('blockId') blockId: string) { return this.s.removeBlock(u.sub, id, blockId); }
  @Get('bookings') bookings(@CurrentUser() u: JwtPayload, @Query('status') status?: string) { return this.s.shopBookings(u.sub, status); }
  @Get('bookings/:id') booking(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.shopBooking(u.sub, id); }
  @Post('bookings/:id/accept') accept(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.accept(u.sub, id); }
  @Post('bookings/:id/decline') decline(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { reason?: string }) { return this.s.decline(u.sub, id, b?.reason); }
  @Post('bookings/:id/handover') handover(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.handover(u.sub, id); }
  @Post('bookings/:id/cancel') cancel(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.shopCancel(u.sub, id); }
  @Post('bookings/:id/return') ret(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.s.markReturned(u.sub, id, b ?? {}); }
}

/** Zana staff: approve cars, watch bookings, settle damage disputes. */
@Controller('admin/rentals')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'STAFF')
export class AdminRentalsController {
  constructor(private s: RentalsService) {}
  @Get('cars') cars(@Query('approval') approval?: string) { return this.s.adminCars(approval); }
  @Get('cars/:id/papers') papers(@Param('id') id: string) { return this.s.adminPapers(id); }
  @Post('cars/:id/approve') approve(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.adminReviewCar(this.s.who(u), id, true); }
  @Post('cars/:id/reject') reject(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { reason?: string }) { return this.s.adminReviewCar(this.s.who(u), id, false, b?.reason); }
  @Get('waiting') waiting() { return this.s.adminWaiting(); }
  @Get('bookings') bookings(@Query('status') status?: string) { return this.s.adminBookings(status); }
  @Post('bookings/:id/resolve') resolve(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.s.adminResolve(this.s.who(u), id, b ?? {}); }
}
