import { Module } from '@nestjs/common';
import { NavigationController } from './navigation.controller';
import { MapsController } from './maps.controller';
import { NavigationService } from './navigation.service';
import { TrafficService } from './traffic.service';

@Module({
  controllers: [NavigationController, MapsController],
  providers: [NavigationService, TrafficService],
  exports: [TrafficService],
})
export class NavigationModule {}
