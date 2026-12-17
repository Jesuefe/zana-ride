import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { CommissionService } from './commission.service';
import { FinancialService } from './financial.service';
import { ImpactFundDisbursementService } from './impact-fund-disbursement.service';
import { FinanceExtensionsService } from './finance-extensions.service';
import { AdminAuditInterceptor } from './admin-audit.interceptor';
import { StorageService } from '../deliveries/storage.service';
import { EmailModule } from '../email/email.module';
import { SmsModule } from '../sms/sms.module';
import { DriversModule } from '../drivers/drivers.module';
import { ZanaAiModule } from '../zana-ai/zana-ai.module';
import { AssistedOnboardingController } from './assisted-onboarding.controller';
import { AssistedOnboardingService } from './assisted-onboarding.service';

@Module({
  imports: [EmailModule, SmsModule, DriversModule, ZanaAiModule],
  controllers: [AdminController, AssistedOnboardingController],
  providers: [AdminService, CommissionService, FinancialService, ImpactFundDisbursementService, FinanceExtensionsService, AdminAuditInterceptor, StorageService, AssistedOnboardingService],
  exports: [CommissionService],
})
export class AdminModule {}