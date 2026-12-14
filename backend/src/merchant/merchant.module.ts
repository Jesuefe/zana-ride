import { EmailModule } from '../email/email.module';
import { Module } from '@nestjs/common';
import { GatewayModule } from '../gateway/gateway.module';
import { EversendPaymentAdapter } from '../wallet/eversend-payment.adapter';
import { EversendService } from '../wallet/eversend.service';
import { WalletModule } from '../wallet/wallet.module';
import { MerchantController, PublicProductsController } from './merchant.controller';
import { MarketplaceController, CustomerOrdersController, MerchantOrdersController } from './orders.controller';
import { AdminMerchantController } from './admin-merchant.controller';
import { MerchantService } from './merchant.service';
import { StorageService } from '../deliveries/storage.service';
import { OrdersService } from './orders.service';
import { PrismaModule } from '../prisma/prisma.module';
import { DeliveriesModule } from '../deliveries/deliveries.module';
import { FinanceModule } from '../finance/finance.module';
import { MarketsModule } from '../markets/markets.module';
import { PromoCodesService } from '../promotions/promo-codes.service';

@Module({
  imports: [EmailModule, PrismaModule, DeliveriesModule, GatewayModule, WalletModule, FinanceModule, MarketsModule],
  controllers: [
    MerchantController,
    PublicProductsController,
    MarketplaceController,
    CustomerOrdersController,
    MerchantOrdersController,
    AdminMerchantController,
  ],
  providers: [PromoCodesService, MerchantService, StorageService, OrdersService, EversendPaymentAdapter, EversendService],
  exports: [MerchantService, OrdersService],
})
export class MerchantModule {}
