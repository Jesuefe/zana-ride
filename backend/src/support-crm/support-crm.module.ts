import { Module } from '@nestjs/common';
import { GatewayModule } from '../gateway/gateway.module';
import { EmailModule } from '../email/email.module';
import { RetentionModule } from '../retention/retention.module';
import { AdminSupportCrmController, CustomerSupportRatingController } from './support-crm.controller';
import { SupportCrmService } from './support-crm.service';
import { GoodwillService } from './goodwill.service';

@Module({ imports: [GatewayModule, EmailModule, RetentionModule], controllers: [AdminSupportCrmController, CustomerSupportRatingController], providers: [SupportCrmService, GoodwillService], exports: [SupportCrmService] })
export class SupportCrmModule {}
