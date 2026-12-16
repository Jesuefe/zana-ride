import { Module } from '@nestjs/common';
import { TripLiveService } from './trip-live.service';

@Module({ providers: [TripLiveService] })
export class TripLiveModule {}
