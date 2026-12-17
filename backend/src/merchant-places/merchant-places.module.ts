import { Module } from '@nestjs/common';
import { StorageService } from '../deliveries/storage.service';
import { AdminMerchantPlacesController, MerchantPlaceController, PlaceApproachController } from './merchant-places.controller';
import { MerchantPlacesService } from './merchant-places.service';

@Module({
  controllers: [MerchantPlaceController, PlaceApproachController, AdminMerchantPlacesController],
  providers: [MerchantPlacesService, StorageService],
})
export class MerchantPlacesModule {}
