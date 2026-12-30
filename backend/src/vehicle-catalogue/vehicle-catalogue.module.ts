import { Module } from '@nestjs/common';
import { StorageService } from '../deliveries/storage.service';
import { VehicleCatalogueController } from './vehicle-catalogue.controller';
import { VehicleCatalogueService } from './vehicle-catalogue.service';

@Module({
  controllers: [VehicleCatalogueController],
  providers: [VehicleCatalogueService, StorageService],
  exports: [VehicleCatalogueService],
})
export class VehicleCatalogueModule {}
