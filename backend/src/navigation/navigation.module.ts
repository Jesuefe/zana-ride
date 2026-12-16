import { Module } from '@nestjs/common';
import { NavigationController } from './navigation.controller';
import { MapsController } from './maps.controller';
import { NavigationService } from './navigation.service';

@Module({ controllers: [NavigationController, MapsController], providers: [NavigationService] })
export class NavigationModule {}
