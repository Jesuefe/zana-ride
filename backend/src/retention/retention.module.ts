import { Module } from '@nestjs/common';
import { RetentionController } from './retention.controller';
import { RetentionService } from './retention.service';
import { CampaignController } from './campaign.controller';
import { CampaignService } from './campaign.service';
import { SmsModule } from '../sms/sms.module';

@Module({ imports: [SmsModule], controllers: [CampaignController, RetentionController], providers: [RetentionService, CampaignService], exports: [RetentionService, CampaignService] })
export class RetentionModule {}
