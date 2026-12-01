import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { FinanceController } from './finance.controller';
import { FinanceService } from './finance.service';
import { FinanceControlService } from './finance-control.service';
import { FinanceFlowController } from './finance-flow.controller';

@Module({
  imports: [PrismaModule],
  controllers: [FinanceController, FinanceFlowController],
  providers: [FinanceService, FinanceControlService],
  exports: [FinanceService, FinanceControlService],
})
export class FinanceModule {}
