import { Module } from '@nestjs/common';
import { GatewayModule } from '../gateway/gateway.module';
import { TripsController, RatingsController, DriverTripsController, AdminTripsController, FareController, PointsController, AdminPointsController, ScheduledRidesController, CustomerReportsController, SurgeController, TripShareController } from './trips.controller';
import { SurgeService } from './surge.service';
import { AdminRideDispatchController } from './ride-dispatch-admin.controller';
import { RideDispatchAdminService } from './ride-dispatch-admin.service';
import { TripSafetyService } from './trip-safety.service';
import { TripsService } from './trips.service';
import { TripStopService } from './trip-stop.service';
import { RatingsService } from './ratings.service';
import { CommissionDebtService } from './commission-debt.service';
import { EversendPaymentAdapter } from '../wallet/eversend-payment.adapter';
import { EversendService } from '../wallet/eversend.service';
import { PointsService } from './points.service';
import { ScheduledRideService } from './scheduled.service';
import { CancellationService } from './cancellation.service';
import { FareService } from './fare.service';
import { PromoCodesService } from '../promotions/promo-codes.service';
import { DriversModule } from '../drivers/drivers.module';
import { PrismaModule } from '../prisma/prisma.module';
import { EmailModule } from '../email/email.module';
import { BusinessModule } from '../business/business.module';

@Module({
  imports: [DriversModule, PrismaModule, GatewayModule, EmailModule, BusinessModule],
  controllers: [
    TripsController,
    DriverTripsController,
    AdminTripsController,
    FareController,
    RatingsController,
    PointsController,
    AdminPointsController,
    ScheduledRidesController,
    CustomerReportsController,
    SurgeController,
    TripShareController,
    AdminRideDispatchController,
  ],
  providers: [PromoCodesService, TripsService, RatingsService, CommissionDebtService, EversendPaymentAdapter, EversendService, PointsService, ScheduledRideService, CancellationService, FareService, SurgeService, TripSafetyService, RideDispatchAdminService, TripStopService],
  exports: [TripStopService, TripsService, PointsService, FareService, SurgeService, CommissionDebtService, TripSafetyService],
})
export class TripsModule {}
