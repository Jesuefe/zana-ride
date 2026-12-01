import { Module } from '@nestjs/common';
import { EversendPaymentAdapter } from '../wallet/eversend-payment.adapter';
import { EversendService } from '../wallet/eversend.service';
import { GatewayModule } from '../gateway/gateway.module';
import { TripsModule } from '../trips/trips.module';
import {
  DeliveriesController,
  MerchantDeliveriesController,
  AdminDeliveriesController,
  LocationCodesController,
  DriverDeliveriesController,
} from './deliveries.controller';
import { DeliveriesService } from './deliveries.service';
import { LocationCodeService } from './location-code.service';
import { StorageService } from './storage.service';
import { FinanceModule } from '../finance/finance.module';
import { EmailModule } from '../email/email.module';
import { DriverMarketModule } from '../driver-market/driver-market.module';
import { PromoCodesService } from '../promotions/promo-codes.service';

@Module({
  imports: [GatewayModule, TripsModule, FinanceModule, EmailModule, DriverMarketModule],
  controllers: [
    DeliveriesController,
    MerchantDeliveriesController,
    AdminDeliveriesController,
    LocationCodesController,
    DriverDeliveriesController,
  ],
  providers: [EversendPaymentAdapter, EversendService, DeliveriesService, LocationCodeService, StorageService, PromoCodesService],
  exports: [DeliveriesService, LocationCodeService],
})
export class DeliveriesModule {}
