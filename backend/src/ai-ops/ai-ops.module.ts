import { Module } from '@nestjs/common';
import { EmailModule } from '../email/email.module';
import { ClaudeClient } from './claude.client';
import { SupportAgentService } from './support-agent.service';
import { DailyDigestService } from './daily-digest.service';
import { EvaWatchService } from './eva-watch.service';
import { StaffAlertsService } from './staff-alerts.service';
import { AlertsController } from './alerts.controller';
import { AiOpsController } from './ai-ops.controller';

@Module({ imports: [EmailModule], controllers: [AiOpsController, AlertsController], providers: [ClaudeClient, SupportAgentService, DailyDigestService, EvaWatchService, StaffAlertsService], exports: [SupportAgentService] })
export class AiOpsModule {}
