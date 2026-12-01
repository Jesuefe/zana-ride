import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { WalletModule } from '../wallet/wallet.module';
import { FinanceModule } from '../finance/finance.module';
import { GatewayModule } from '../gateway/gateway.module';
import { EmailModule } from '../email/email.module';
import { DriverMarketService } from './driver-market.service';
import { DriverMarketController } from './driver-market.controller';

@Module({
  imports: [PrismaModule, WalletModule, FinanceModule, GatewayModule, EmailModule],
  controllers: [DriverMarketController],
  providers: [DriverMarketService],
  exports: [DriverMarketService],
})
export class DriverMarketModule {}
