import { Module } from '@nestjs/common';
import { GatewayModule } from '../gateway/gateway.module';
import { EmailModule } from '../email/email.module';
import { AdminSupportCrmController, CustomerSupportRatingController } from './support-crm.controller';
import { SupportCrmService } from './support-crm.service';

@Module({ imports: [GatewayModule, EmailModule], controllers: [AdminSupportCrmController, CustomerSupportRatingController], providers: [SupportCrmService], exports: [SupportCrmService] })
export class SupportCrmModule {}
