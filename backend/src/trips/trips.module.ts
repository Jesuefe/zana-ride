import { Module } from '@nestjs/common';
import { GatewayModule } from '../gateway/gateway.module';
import { TripsController, RatingsController, DriverTripsController, AdminTripsController, FareController, PointsController, ScheduledRidesController, CustomerReportsController, SurgeController } from './trips.controller';
import { SurgeService } from './surge.service';
import { TripsService } from './trips.service';
import { RatingsService } from './ratings.service';
import { CommissionDebtService } from './commission-debt.service';
import { PaypackPaymentAdapter } from '../wallet/paypack-payment.adapter';
import { PaypackService } from '../wallet/paypack.service';
import { PointsService } from './points.service';
import { ScheduledRideService } from './scheduled.service';
import { CancellationService } from './cancellation.service';
import { FareService } from './fare.service';
import { PromoCodesService } from '../promotions/promo-codes.service';
import { DriversModule } from '../drivers/drivers.module';
import { PrismaModule } from '../prisma/prisma.module';
import { EmailModule } from '../email/email.module';

@Module({
  imports: [DriversModule, PrismaModule, GatewayModule, EmailModule],
  controllers: [
    TripsController,
    DriverTripsController,
    AdminTripsController,
    FareController,
    RatingsController,
    PointsController,
    ScheduledRidesController,
    CustomerReportsController,
    SurgeController,
  ],
  providers: [PromoCodesService, TripsService, RatingsService, CommissionDebtService, PaypackPaymentAdapter, PaypackService, PointsService, ScheduledRideService, CancellationService, FareService, SurgeService],
  exports: [TripsService, FareService, SurgeService, CommissionDebtService],
})
export class TripsModule {}
