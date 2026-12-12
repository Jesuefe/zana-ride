import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { BadRequestException } from '@nestjs/common';
import { JwtAuthGuard, RolesGuard, Roles } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { RideDispatchAdminService } from './ride-dispatch-admin.service';
import { TripsService } from './trips.service';

/**
 * Manual ride dispatch for the ops team. Shows every online rider and every
 * ride that is still waiting for one, ranks the closest riders for a ride
 * (even when they are outside the automatic search radius) and lets ops
 * assign the ride to a rider they have phoned.
 */
@Controller('admin/ride-dispatch')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'STAFF')
export class AdminRideDispatchController {
  constructor(
    private dispatch: RideDispatchAdminService,
    private trips: TripsService,
  ) {}

  @Get('overview')
  overview() {
    return this.dispatch.overview();
  }

  @Get('requests/:id/candidates')
  candidates(@Param('id') id: string) {
    return this.dispatch.candidatesForRide(id);
  }

  @Post('requests/:id/assign')
  assign(@Param('id') id: string, @Body() body: { driverId?: string }, @CurrentUser() user: JwtPayload) {
    if (!body?.driverId) throw new BadRequestException('driverId is required');
    return this.trips.adminAssignRide(id, body.driverId, (user as any)?.sub ?? (user as any)?.id);
  }
}
