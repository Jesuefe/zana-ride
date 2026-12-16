import { Module } from '@nestjs/common';
import { StaffPerformanceController } from './staff-performance.controller';
import { StaffPerformanceService } from './staff-performance.service';
import { ScorecardService } from './scorecard.service';

@Module({ controllers: [StaffPerformanceController], providers: [StaffPerformanceService, ScorecardService], exports: [StaffPerformanceService, ScorecardService] })
export class StaffPerformanceModule {}
