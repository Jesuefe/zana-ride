import { BadRequestException, Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard, RolesGuard, Roles } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { DiscoveryService } from './discovery.service';

// Public: browsing nearby merchants needs no sign-in. The customer's coordinates
// are used for this request only and are never stored or logged.
@Controller('discovery')
export class DiscoveryController {
  constructor(private discovery: DiscoveryService) {}

  @Throttle({ short: { limit: 5, ttl: 1000 }, long: { limit: 60, ttl: 60000 } })
  @Get('merchants')
  nearby(
    @Query('lat') lat?: string, @Query('lng') lng?: string, @Query('radiusKm') radiusKm?: string,
    @Query('category') category?: string, @Query('q') q?: string,
    @Query('page') page?: string, @Query('limit') limit?: string,
  ) {
    if (lat === undefined || lng === undefined || lat === '' || lng === '') throw new BadRequestException('LOCATION_REQUIRED');
    if (category && !['FOOD', 'GIFTS', 'GOODS'].includes(category)) throw new BadRequestException('INVALID_CATEGORY');
    return this.discovery.nearby({
      lat: Number(lat), lng: Number(lng),
      radiusKm: radiusKm ? Number(radiusKm) : undefined,
      category, q: q?.trim().slice(0, 60) || undefined,
      page: page ? Number(page) : undefined, limit: limit ? Number(limit) : undefined,
    });
  }
}

// ADMIN only (STAFF are excluded by @Roles and by the staff route allow-list).
@Controller('admin/merchants')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminDiscoveryController {
  constructor(private discovery: DiscoveryService) {}

  @Patch(':id/location')
  setLocation(@CurrentUser() admin: JwtPayload, @Param('id') id: string, @Body() body: { lat: number; lng: number; address?: string }) {
    return this.discovery.setMerchantLocation(admin.sub, id, body?.lat, body?.lng, body?.address);
  }

  @Patch(':id/location/verify')
  verify(@CurrentUser() admin: JwtPayload, @Param('id') id: string, @Body() body?: { lat?: number; lng?: number }) {
    return this.discovery.verifyMerchantLocation(admin.sub, id, body);
  }

  @Patch(':id/location/reject')
  reject(@CurrentUser() admin: JwtPayload, @Param('id') id: string, @Body() body: { reason: string; lat?: number; lng?: number }) {
    return this.discovery.rejectMerchantLocation(admin.sub, id, body?.reason, body);
  }

  @Patch(':id/location/unverify')
  unverify(@CurrentUser() admin: JwtPayload, @Param('id') id: string) {
    return this.discovery.unverifyMerchantLocation(admin.sub, id);
  }

  @Patch(':id/featured')
  featured(@CurrentUser() admin: JwtPayload, @Param('id') id: string, @Body() body: { featured: boolean; rank?: number | null }) {
    return this.discovery.setFeatured(admin.sub, id, body?.featured, body?.rank);
  }

  @Get(':id/branches')
  branches(@Param('id') id: string) { return this.discovery.listBranches(id); }

  @Post(':id/branches')
  createBranch(@CurrentUser() admin: JwtPayload, @Param('id') id: string, @Body() body: any) {
    return this.discovery.createBranch(admin.sub, id, body);
  }

  @Patch('branches/:branchId')
  updateBranch(@CurrentUser() admin: JwtPayload, @Param('branchId') branchId: string, @Body() body: any) {
    return this.discovery.updateBranch(admin.sub, branchId, body);
  }
}
