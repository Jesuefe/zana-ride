import { Body, Controller, ForbiddenException, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, RolesGuard, Roles } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { TripsService } from './trips.service';
import { PointsService } from './points.service';
import { ScheduledRideService } from './scheduled.service';
import { PrismaService } from '../prisma/prisma.service';
import { RatingsService } from './ratings.service';
import { FareService } from './fare.service';
import { SurgeService } from './surge.service';
import { TripSafetyService } from './trip-safety.service';
import { TripStopService } from './trip-stop.service';
import { Delete } from '@nestjs/common';
import { PromoCodesService } from '../promotions/promo-codes.service';
import { DriversService } from '../drivers/drivers.service';
import { ServiceType, TripStatus } from '@prisma/client';

@Controller('rides')
@UseGuards(JwtAuthGuard)
export class TripsController {
  constructor(
    private tripsService: TripsService,
    private driversService: DriversService,
    private promoCodes: PromoCodesService,
    private safety: TripSafetyService,
    private stops: TripStopService,
  ) {}

  // Pickup PIN to read to the driver + live share link for this ride.
  // Customer side of "driver requests payment"
  @Get('payment-request')
  paymentRequest(@CurrentUser() user: JwtPayload) { return this.tripsService.pendingPaymentFor(user.sub); }

  @Post(':id/pay-momo')
  payMomo(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Body() body: { phone?: string; otpPinId?: string; otpPin?: string }) {
    return this.tripsService.chargeMomo(id, user.sub, body?.phone, body?.otpPinId && body?.otpPin ? { pinId: body.otpPinId, pin: body.otpPin } : undefined, true);
  }

  @Get(':id/momo-status')
  customerMomoStatus(@Param('id') id: string) { return this.tripsService.checkMomoStatus(id); }

  @Get(':id/safety')
  safetyInfo(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.safety.safetyFor(id, user.sub);
  }

  @Post(':id/share')
  share(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Body() body: { email?: string }) {
    return this.safety.emailShare(id, user.sub, body?.email);
  }

  @Get('history')
  myRides(@CurrentUser() user: JwtPayload) {
    return this.tripsService.findForCustomer(user.sub);
  }

  @Post('estimate')
  estimate(
    @CurrentUser() user: JwtPayload,
    @Body()
    body: {
      serviceType: ServiceType;
      pickup: { lat: number; lng: number };
      destination: { lat: number; lng: number };
    },
  ) {
    return this.tripsService.estimate(body.pickup, body.destination, body.serviceType, user.sub);
  }

  @Post('promo/validate')
  async validatePromo(@CurrentUser() user: JwtPayload, @Body() body: { code: string; serviceType: ServiceType; amount: number }) {
    const result = await this.promoCodes.validate(user.sub, body.code, 'RIDES', Number(body.amount));
    return { code: result.promo.code, discountAmount: result.discountAmount, originalAmount: result.originalAmount, payableAmount: result.payableAmount };
  }

  @Post()
  create(
    @CurrentUser() user: JwtPayload,
    @Body()
    body: {
      serviceType: ServiceType;
      pickupAddress: string;
      pickupLat: number;
      pickupLng: number;
      destinationAddress: string;
      destinationLat: number;
      destinationLng: number;
      count?: number;
      paymentMethod?: string;
      expectedFare?: number;
      promoCode?: string;
      businessId?: string;
    },
  ) {
    const { count, ...tripData } = body;
    if (count && count > 1) {
      return this.tripsService.createGroup(user.sub, tripData, count);
    }
    return this.tripsService.create(user.sub, tripData);
  }

  @Get('group/:groupId')
  findGroup(@Param('groupId') groupId: string) {
    return this.tripsService.findByGroupId(groupId);
  }

  @Get(':id')
  async findOne(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    const trip = await this.tripsService.findById(id);
    if (trip.customerId !== user.sub) {
      throw new ForbiddenException('This ride does not belong to you');
    }
    return trip;
  }

  @Post(':id/stop/quote')
  quoteStop(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Body() body: { lat: number; lng: number; address?: string }) {
    return this.stops.quote(id, user.sub, { lat: Number(body.lat), lng: Number(body.lng), address: body.address });
  }

  @Post(':id/stop')
  requestStop(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() body: { lat: number; lng: number; address?: string; expectedExtra?: number },
  ) {
    return this.stops.request(id, user.sub, { lat: Number(body.lat), lng: Number(body.lng), address: body.address, expectedExtra: body.expectedExtra });
  }

  @Delete(':id/stop')
  cancelStop(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.stops.cancelRequest(id, user.sub);
  }

  @Post(':id/cancel')
  cancel(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Body() body?: { reason?: string }) {
    return this.tripsService.cancel(id, 'CUSTOMER', user.sub, body?.reason);
  }

  @Post(':id/report')
  report(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() body: { reason: string; details?: string },
  ) {
    return this.tripsService.report(id, user.sub, body.reason, body.details);
  }
}

@Controller('driver/rides')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('DRIVER')
export class DriverTripsController {
  constructor(
    private tripsService: TripsService,
    private driversService: DriversService,
    private safety: TripSafetyService,
    private stops: TripStopService,
  ) {}

  @Post(':id/stop/accept')
  async acceptStop(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    const driver = await this.driversService.findByUserId(user.sub);
    return this.stops.accept(id, driver.id);
  }

  @Post(':id/stop/decline')
  async declineStop(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    const driver = await this.driversService.findByUserId(user.sub);
    return this.stops.decline(id, driver.id);
  }

  @Post(':id/stop/arrive')
  async arriveStop(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    const driver = await this.driversService.findByUserId(user.sub);
    return this.stops.arrive(id, driver.id);
  }

  @Post(':id/stop/depart')
  async departStop(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    const driver = await this.driversService.findByUserId(user.sub);
    return this.stops.depart(id, driver.id);
  }

  @Get('searching')
  async searching(@CurrentUser() user: JwtPayload) {
    const driver = await this.driversService.findByUserId(user.sub);
    return this.tripsService.findSearchingTrips(driver.serviceType);
  }

  @Get('offers')
  async myOffers(@CurrentUser() user: JwtPayload) {
    const driver = await this.driversService.findByUserId(user.sub);
    return this.tripsService.findMyOffers(driver.id);
  }

  @Post('offers/:id/decline')
  async declineOffer(@CurrentUser() user: JwtPayload, @Param('id') offerId: string) {
    const driver = await this.driversService.findByUserId(user.sub);
    return this.tripsService.declineOffer(offerId, driver.id);
  }

  @Get('active')
  async active(@CurrentUser() user: JwtPayload) {
    const driver = await this.driversService.findByUserId(user.sub);
    return this.tripsService.findActiveForDriver(driver.id);
  }

  @Post(':id/accept')
  async accept(@CurrentUser() user: JwtPayload, @Param('id') tripId: string) {
    const driver = await this.driversService.findByUserId(user.sub);
    return this.tripsService.assignDriver(tripId, driver.id);
  }

  @Post(':id/arrive')
  async arrive(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    const driver = await this.driversService.findByUserId(user.sub);
    const trip = await this.tripsService.findById(id);
    if (trip.driverId !== driver.id) {
      throw new ForbiddenException('This ride is not assigned to you');
    }
    return this.tripsService.updateStatus(id, TripStatus.DRIVER_ARRIVED);
  }

  @Post(':id/start')
  async start(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Body() body: { pin?: string }) {
    const driver = await this.driversService.findByUserId(user.sub);
    const trip = await this.tripsService.findById(id);
    if (trip.driverId !== driver.id) {
      throw new ForbiddenException('This ride is not assigned to you');
    }
    await this.safety.checkPin(id, body?.pin);
    return this.tripsService.updateStatus(id, TripStatus.RIDE_IN_PROGRESS);
  }

  @Post(':id/complete')
  async complete(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    const driver = await this.driversService.findByUserId(user.sub);
    const trip = await this.tripsService.findById(id);
    if (trip.driverId !== driver.id) {
      throw new ForbiddenException('This ride is not assigned to you');
    }
    return this.tripsService.updateStatus(id, TripStatus.RIDE_COMPLETED);
  }

  // Driver asks the customer to pay: opens a payment screen in the customer's app
  @Post(':id/request-payment')
  requestPayment(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.tripsService.requestPayment(id, user.sub);
  }

  // Driver triggers the MoMo prompt — phone can be corrected before sending
  @Post(':id/momo-charge')
  momoCharge(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() body: { phone?: string; otpPinId?: string; otpPin?: string },
  ) {
    return this.tripsService.chargeMomo(id, user.sub, body?.phone, body?.otpPinId && body?.otpPin ? { pinId: body.otpPinId, pin: body.otpPin } : undefined);
  }

  @Get(':id/momo-status')
  momoStatus(@Param('id') id: string) {
    return this.tripsService.checkMomoStatus(id);
  }

  @Post(':id/collect-cash')
  collectCashInstead(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.tripsService.collectCashInstead(id, user.sub);
  }

  @Post(':id/decline')
  decline(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() body: { reason?: string },
  ) {
    return this.tripsService.cancel(id, 'DRIVER', user.sub, body?.reason);
  }
}

@Controller('admin/trips')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'STAFF')
export class AdminTripsController {
  constructor(private tripsService: TripsService) {}

  @Get('monitor')
  findActiveForMonitor() {
    return this.tripsService.findActiveForAdmin();
  }

  @Get()
  findAll() {
    return this.tripsService.findAllForAdmin();
  }

  @Get('reports')
  listReports(@Query('status') status?: 'OPEN' | 'RESOLVED') {
    return this.tripsService.listReports(status);
  }

  @Patch('reports/:reportId/resolve')
  resolveReport(@CurrentUser() user: JwtPayload, @Param('reportId') reportId: string) {
    return this.tripsService.resolveReport(reportId, user.sub);
  }
}

// Fare rates are readable by anyone (the customer app needs them to show
// estimates) but only an admin can change them.
@Controller('fares')
export class FareController {
  constructor(private fareService: FareService) {}

  @Get()
  findAll() {
    return this.fareService.findAll();
  }

  @Patch(':serviceType')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  update(
    @Param('serviceType') serviceType: ServiceType,
    @Body() body: { base?: number; perKm?: number; bookingFee?: number; minimum?: number },
  ) {
    return this.fareService.update(serviceType, body);
  }
}

// Surge pricing. Anyone signed in can see the live multiplier for a point
// (the customer app shows it before booking); only admins change rules.
@Controller('surge')
@UseGuards(JwtAuthGuard)
export class SurgeController {
  constructor(private surge: SurgeService) {}

  @Get('quote')
  quote(@Query('lat') lat: string, @Query('lng') lng: string, @Query('serviceType') serviceType = 'BIKE') {
    const la = Number(lat), ln = Number(lng);
    if (!Number.isFinite(la) || !Number.isFinite(ln)) return { multiplier: 1, reason: null, label: null, zoneId: null, zoneName: null };
    return this.surge.quote(la, ln, String(serviceType).toUpperCase());
  }

  @Get('map')
  map(@Query('serviceType') serviceType = 'BIKE') {
    return this.surge.driverMap(String(serviceType).toUpperCase());
  }

  @Get('admin')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  overview() { return this.surge.overview(); }

  @Get('admin/dispatch')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  dispatch(@Query('hours') hours?: string) { return this.surge.dispatchMetrics(Number(hours) || 24); }

  @Post('admin/rules')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  create(@CurrentUser() user: JwtPayload, @Body() body: any) { return this.surge.createRule(body, user.sub); }

  @Patch('admin/rules/:id')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  update(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Body() body: any) { return this.surge.updateRule(id, body, user.sub); }

  @Delete('admin/rules/:id')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  remove(@CurrentUser() user: JwtPayload, @Param('id') id: string) { return this.surge.deleteRule(id, user.sub); }

  @Post('admin/quick')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  quick(@CurrentUser() user: JwtPayload, @Body() body: any) { return this.surge.quickSurge(body, user.sub); }

  @Patch('admin/settings')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  settings(@CurrentUser() user: JwtPayload, @Body() body: any) { return this.surge.updateSettings(body, user.sub); }
}

@Controller('ratings')
@UseGuards(JwtAuthGuard)
export class RatingsController {
  constructor(private ratingsService: RatingsService) {}

  @Post('trip/:tripId')
  rate(
    @CurrentUser() user: JwtPayload,
    @Param('tripId') tripId: string,
    @Body() body: { score: number; comment?: string; raterRole: 'CUSTOMER' | 'DRIVER' },
  ) {
    return this.ratingsService.rateTrip({
      tripId,
      raterId: user.sub,
      raterRole: body.raterRole,
      score: body.score,
      comment: body.comment,
    });
  }

  @Get('pending')
  pending(@CurrentUser() user: JwtPayload) {
    return this.ratingsService.getPendingRating(user.sub);
  }

  @Get('driver/:driverId/stats')
  driverStats(@Param('driverId') driverId: string) {
    return this.ratingsService.getDriverStats(driverId);
  }
}

@Controller('points')
@UseGuards(JwtAuthGuard)
export class PointsController {
  constructor(private pointsService: PointsService) {}

  @Get('me')
  getBalance(@CurrentUser() user: JwtPayload) {
    return this.pointsService.getBalance(user.sub);
  }

  @Post('redeem')
  redeem(@CurrentUser() user: JwtPayload, @Body() body: { points: number }) {
    return this.pointsService.redeem(user.sub, body.points);
  }
}

// Zana Points for the books: issued, redeemed and what is still owed to customers.
@Controller('admin/points')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminPointsController {
  constructor(private pointsService: PointsService) {}

  @Get('summary')
  summary(@Query('days') days?: string) {
    const d = Number(days);
    return this.pointsService.adminSummary(Number.isFinite(d) && d > 0 ? new Date(Date.now() - Math.min(d, 1000) * 86400000) : undefined);
  }
}

@Controller('scheduled-rides')
@UseGuards(JwtAuthGuard)
export class ScheduledRidesController {
  constructor(private scheduledService: ScheduledRideService) {}

  @Post()
  create(@CurrentUser() user: JwtPayload, @Body() body: any) {
    return this.scheduledService.create(user.sub, { ...body, scheduledFor: new Date(body.scheduledFor) });
  }

  @Get('me')
  getMine(@CurrentUser() user: JwtPayload) {
    return this.scheduledService.getMyScheduled(user.sub);
  }

  @Patch(':id/cancel')
  cancel(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.scheduledService.cancel(id, user.sub);
  }
}

@Controller('reports')
@UseGuards(JwtAuthGuard)
export class CustomerReportsController {
  constructor(private prisma: PrismaService) {}

  @Post('customer')
  async reportCustomer(@CurrentUser() user: JwtPayload, @Body() body: { tripId: string; reason: string; details?: string }) {
    // Find the trip to get the customer ID
    const trip = await this.prisma.trip.findUnique({ where: { id: body.tripId } });
    if (!trip) throw new Error('Trip not found');
    return this.prisma.customerReport.create({
      data: {
        reporterId: user.sub,
        reportedId: trip.customerId,
        tripId: body.tripId,
        reason: body.reason,
        details: body.details,
      },
    });
  }
}

// Public live-trip page data, reached through an unguessable link the
// passenger chose to share. Read-only and expires with the trip.
@Controller('public/trip-share')
export class TripShareController {
  constructor(private safety: TripSafetyService) {}

  @Get(':token')
  view(@Param('token') token: string) {
    return this.safety.publicView(token);
  }
}
