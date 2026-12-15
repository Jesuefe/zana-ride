import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, UseGuards, UseInterceptors } from '@nestjs/common';
import { AdminAuditInterceptor } from '../admin/admin-audit.interceptor';
import { JwtAuthGuard, RolesGuard, Roles } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { PackagingService } from './packaging.service';

@Controller('packaging')
export class PackagingPublicController {
  constructor(private svc: PackagingService) {}
  // Pre-payment preview; createOrder recomputes the same figure and rejects if it differs.
  @UseGuards(JwtAuthGuard)
  @Post('quote')
  quote(@Body() b: { merchantId: string; items: { productId: string; quantity: number }[] }) {
    return this.svc.quote(b.merchantId, b.items);
  }
}

@Controller('merchant/packaging')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('MERCHANT')
export class MerchantPackagingController {
  constructor(private svc: PackagingService) {}
  @Get() overview(@CurrentUser() u: JwtPayload) { return this.svc.myOverview(u.sub); }
  @Get('catalog') catalog(@CurrentUser() u: JwtPayload) { return this.svc.catalogForMerchant(u.sub); }
  @Put('rules') saveRule(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.svc.saveRule(u.sub, b); }
  @Patch('rules/:id') toggle(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { enabled: boolean }) { return this.svc.toggleRule(u.sub, id, b.enabled); }
  @Delete('rules/:id') del(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.svc.deleteRule(u.sub, id); }
  @Post('requests') request(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.svc.createRequest(u.sub, b); }
  @Post('requests/:id/receive') receive(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.svc.merchantReceive(u.sub, id, b); }
  @Post('requests/:id/cancel') cancel(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.svc.cancelRequest(u.sub, id); }
}

@Controller('admin/packaging')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'STAFF')
@UseInterceptors(AdminAuditInterceptor)
export class AdminPackagingController {
  constructor(private svc: PackagingService) {}
  @Get('catalog') catalog() { return this.svc.adminCatalog(); }
  @Get('merchants/:id/rules') rules(@Param('id') id: string) { return this.svc.adminRules(id); }
  @Put('merchants/:id/rules') saveRule(@Param('id') id: string, @Body() b: any) { return this.svc.adminSaveRule(id, b); }
  @Delete('merchants/:id/rules/:ruleId') delRule(@Param('id') id: string, @Param('ruleId') ruleId: string) { return this.svc.adminDeleteRule(id, ruleId); }
  @Get('merchant-stock') merchantStock() { return this.svc.adminMerchantStock(); }
  @Post('catalog') create(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.svc.adminCreate(u.sub, b); }
  @Patch('catalog/:id') update(@Param('id') id: string, @Body() b: any) { return this.svc.adminUpdate(id, b); }
  @Post('catalog/:id/restock') restock(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.svc.adminRestock(u.sub, id, b); }
  @Get('requests') requests(@Query('status') status?: string) { return this.svc.adminRequests(status); }
  @Post('requests/:id/approve') approve(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { adminNote?: string; quantities?: Record<string, number> }) { return this.svc.adminDecide(u.sub, id, true, b?.adminNote, b?.quantities); }
  @Post('requests/:id/reject') reject(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { adminNote?: string }) { return this.svc.adminDecide(u.sub, id, false, b?.adminNote); }
  @Patch('merchants/:id/capacity') capacity(@Param('id') id: string, @Body() b: { maxHold: number | null }) { return this.svc.adminSetCapacity(id, b?.maxHold ?? null); }
  @Get('overview') overview() { return this.svc.adminOverview(); }
  @Post('dispatch') dispatch(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.svc.adminDispatch(u.sub, b); }
  @Post('requests/:id/recall') recall(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.svc.adminRecall(u.sub, id); }
  @Post('requests/:id/fulfil') fulfil(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.svc.adminFulfil(u.sub, id); }
  @Patch('merchants/:id/type') setType(@Param('id') id: string, @Body() b: { merchantType: string }) { return this.svc.adminSetMerchantType(id, b.merchantType); }
  @Get('report') report(@Query('from') from?: string, @Query('to') to?: string) { return this.svc.adminReport(from, to); }
}
