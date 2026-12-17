import { Body, Controller, Delete, Get, Param, Post, Put, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard, Roles, RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { MerchantPlacesService } from './merchant-places.service';

function send(res: Response, f: { data: Buffer; contentType: string }) {
  res.setHeader('Content-Type', f.contentType);
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.send(f.data);
}

@Controller('merchant/place')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('MERCHANT')
export class MerchantPlaceController {
  constructor(private svc: MerchantPlacesService) {}

  @Get() current(@CurrentUser() u: JwtPayload) { return this.svc.current(u.sub); }
  @Get('history') history(@CurrentUser() u: JwtPayload) { return this.svc.history(u.sub); }
  @Put() save(@CurrentUser() u: JwtPayload, @Body() body: any) { return this.svc.saveDraft(u.sub, body); }
  @Post('entrances') addEntrance(@CurrentUser() u: JwtPayload, @Body() body: any) { return this.svc.addEntrance(u.sub, body); }
  @Delete('entrances/:id') rmEntrance(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.svc.removeEntrance(u.sub, id); }
  @Post('routes') addRoute(@CurrentUser() u: JwtPayload, @Body() body: any) { return this.svc.addRoute(u.sub, body); }
  @Delete('routes/:id') rmRoute(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.svc.removeRoute(u.sub, id); }
  @Post('evidence') addEvidence(@CurrentUser() u: JwtPayload, @Body() body: any) { return this.svc.addEvidence(u.sub, body); }
  @Delete('evidence/:id') rmEvidence(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.svc.removeEvidence(u.sub, id); }
  @Post('submit') submit(@CurrentUser() u: JwtPayload) { return this.svc.submit(u.sub); }
  @Get('media/:id') async media(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Query('size') size: string, @Res() res: Response) { send(res, await this.svc.mediaForMerchant(u.sub, id, size)); }
}

/** Riders and drivers see only verified approach details for a merchant. */
@Controller('merchant-places')
@UseGuards(JwtAuthGuard)
export class PlaceApproachController {
  constructor(private svc: MerchantPlacesService) {}
  @Get(':merchantId/approach') approach(@Param('merchantId') merchantId: string) { return this.svc.approach(merchantId); }
}

@Controller('admin/merchant-places')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'STAFF')
export class AdminMerchantPlacesController {
  constructor(private svc: MerchantPlacesService) {}
  @Get() list(@Query('status') status: string) { return this.svc.adminList(status); }
  @Get('media/:id') async media(@Param('id') id: string, @Query('size') size: string, @Res() res: Response) { send(res, await this.svc.mediaForAdmin(id, size)); }
  @Get(':id') get(@Param('id') id: string) { return this.svc.adminGet(id); }
  @Post(':id/review') review(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() body: any) { return this.svc.adminReview(u.sub, id, body); }
}
