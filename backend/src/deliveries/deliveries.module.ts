import { Module } from '@nestjs/common';
import { PaypackPaymentAdapter } from '../wallet/paypack-payment.adapter';
import { PaypackService } from '../wallet/paypack.service';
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
import { PromoCodesService } from '../promotions/promo-codes.service';

@Module({
  imports: [GatewayModule, TripsModule, FinanceModule, EmailModule],
  controllers: [
    DeliveriesController,
    MerchantDeliveriesController,
    AdminDeliveriesController,
    LocationCodesController,
    DriverDeliveriesController,
  ],
  providers: [PaypackPaymentAdapter, PaypackService, DeliveriesService, LocationCodeService, StorageService, PromoCodesService],
  exports: [DeliveriesService, LocationCodeService],
})
export class DeliveriesModule {}
