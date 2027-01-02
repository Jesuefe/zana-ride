import { Module } from '@nestjs/common';
import { StaffPerformanceController } from './staff-performance.controller';
import { StaffPerformanceService } from './staff-performance.service';
import { StaffPresenceModule } from '../staff-presence/staff-presence.module';
import { ScorecardService } from './scorecard.service';

@Module({ imports: [StaffPresenceModule], controllers: [StaffPerformanceController], providers: [StaffPerformanceService, ScorecardService], exports: [StaffPerformanceService, ScorecardService] })
export class StaffPerformanceModule {}
