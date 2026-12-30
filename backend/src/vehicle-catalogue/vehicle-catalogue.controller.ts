import { Controller, Get, Header } from '@nestjs/common';
import { VehicleCatalogueService } from './vehicle-catalogue.service';

// Public: the list of vehicles drivers can pick from (no personal data).
@Controller('vehicle-catalogue')
export class VehicleCatalogueController {
  constructor(private catalogue: VehicleCatalogueService) {}

  @Get()
  @Header('Cache-Control', 'public, max-age=300')
  list() { return this.catalogue.list(); }
}
