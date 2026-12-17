import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, Roles, RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { RoadReportsService } from './road-reports.service';

/** Drivers report road problems and confirm each other's reports. Reporter identities are never returned. */
@Controller('driver/reports')
@UseGuards(JwtAuthGuard)
export class RoadReportsController {
  constructor(private svc: RoadReportsService) {}

  @Get()
  nearby(@CurrentUser() user: JwtPayload, @Query('lat') lat: string, @Query('lng') lng: string, @Query('radiusKm') radiusKm: string) {
    return this.svc.nearby(user.sub, Number(lat), Number(lng), Number(radiusKm));
  }

  @Post()
  create(@CurrentUser() user: JwtPayload, @Body() body: { kind?: string; lat?: number; lng?: number }) {
    return this.svc.create(user.sub, body);
  }

  @Post(':id/vote')
  vote(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Body() body: { vote?: string }) {
    return this.svc.vote(user.sub, id, String(body?.vote ?? ''));
  }
}

@Controller('admin/road-reports')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'STAFF')
export class AdminRoadReportsController {
  constructor(private svc: RoadReportsService) {}

  @Get() list(@Query('days') days: string) { return this.svc.adminList(Number(days) || 7); }
  @Get('false-reporters') falseReporters() { return this.svc.adminFalseReporters(); }
  @Post(':id/dismiss') dismiss(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Body() body: { reason?: string }) { return this.svc.adminDismiss(id, user.sub, body?.reason); }
  @Post(':id/confirm') confirm(@Param('id') id: string) { return this.svc.adminConfirm(id); }
  @Post(':id/expiry') expiry(@Param('id') id: string, @Body() body: { minutes?: number }) { return this.svc.adminSetExpiry(id, Number(body?.minutes)); }
}
