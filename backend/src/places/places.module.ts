import { Module } from '@nestjs/common';
import { NavigationModule } from '../navigation/navigation.module';
import { AdminMapsController, DriverPlacesController, PickupPointsController } from './places.controller';
import { PlacesService } from './places.service';

@Module({ imports: [NavigationModule], controllers: [DriverPlacesController, PickupPointsController, AdminMapsController], providers: [PlacesService] })
export class PlacesModule {}
