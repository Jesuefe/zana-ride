import { Module } from '@nestjs/common';
import { AdminRoadReportsController, RoadReportsController } from './road-reports.controller';
import { RoadReportsService } from './road-reports.service';

@Module({ controllers: [RoadReportsController, AdminRoadReportsController], providers: [RoadReportsService] })
export class RoadReportsModule {}
