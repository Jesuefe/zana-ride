import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, Roles, RolesGuard } from '../auth/roles.guard';
import { NavigationService } from './navigation.service';

@Controller('driver/navigation')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('DRIVER')
export class NavigationController {
  constructor(private nav: NavigationService) {}

  @Get('route')
  route(@Query('fromLat') fromLat: string, @Query('fromLng') fromLng: string, @Query('toLat') toLat: string, @Query('toLng') toLng: string) {
    return this.nav.route({ lat: Number(fromLat), lng: Number(fromLng) }, { lat: Number(toLat), lng: Number(toLng) });
  }
}
