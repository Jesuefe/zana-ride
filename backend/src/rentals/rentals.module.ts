import { Module } from '@nestjs/common';
import { GatewayModule } from '../gateway/gateway.module';
import { PrismaModule } from '../prisma/prisma.module';
import { EmailModule } from '../email/email.module';
import { WalletModule } from '../wallet/wallet.module';
import { FinanceModule } from '../finance/finance.module';
import { StorageService } from '../deliveries/storage.service';
import { RentalsService } from './rentals.service';
import { RentalsJobs } from './rentals.jobs';
import { AdminRentalsController, MerchantRentalsController, RentalsController } from './rentals.controller';

@Module({
  imports: [PrismaModule, GatewayModule, EmailModule, WalletModule, FinanceModule],
  controllers: [RentalsController, MerchantRentalsController, AdminRentalsController],
  providers: [RentalsService, RentalsJobs, StorageService],
})
export class RentalsModule {}
