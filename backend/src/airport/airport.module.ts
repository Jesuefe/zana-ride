import { Module } from '@nestjs/common';
import { GatewayModule } from '../gateway/gateway.module';
import { PrismaModule } from '../prisma/prisma.module';
import { WalletModule } from '../wallet/wallet.module';
import { FinanceModule } from '../finance/finance.module';
import { EmailModule } from '../email/email.module';
import { AirportService } from './airport.service';
import { AirportJobs } from './airport.jobs';
import { AdminAirportController, AirportController, DriverAirportController } from './airport.controller';

@Module({
  imports: [PrismaModule, GatewayModule, WalletModule, FinanceModule, EmailModule],
  controllers: [AirportController, DriverAirportController, AdminAirportController],
  providers: [AirportService, AirportJobs],
})
export class AirportModule {}
