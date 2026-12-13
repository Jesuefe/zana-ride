import { Body, Controller, Get, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, RolesGuard, Roles } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { PackagingService } from './packaging.service';
import { PackagingStockService } from './packaging-stock.service';

// A merchant is always resolved from the signed-in user, never from the request,
// so one merchant cannot read or change another's packaging.
@Controller('merchant')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('MERCHANT')
export class MerchantPackagingController {
  constructor(private packaging: PackagingService) {}

  @Get('packaging')
  overview(@CurrentUser() user: JwtPayload) {
    return this.packaging.merchantOverview(user.sub);
  }

  @Post('packaging/items')
  createItem(@CurrentUser() user: JwtPayload, @Body() body: unknown) {
    return this.packaging.createOwnItem(user.sub, body);
  }

  @Patch('packaging/items/:id')
  updateItem(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Body() body: unknown) {
    return this.packaging.updateOwnItem(user.sub, id, body);
  }

  @Put('packaging/default')
  setDefault(@CurrentUser() user: JwtPayload, @Body() body: unknown) {
    return this.packaging.setRules(user.sub, null, body);
  }

  @Get(['products/:id/packaging', 'menu/:id/packaging'])
  productRules(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.packaging.productRules(user.sub, id);
  }

  @Put(['products/:id/packaging', 'menu/:id/packaging'])
  setProductRules(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Body() body: unknown) {
    return this.packaging.setRules(user.sub, id, body);
  }
}

// STAFF are narrowed further by their access role in RolesGuard.
@Controller('admin/packaging')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'STAFF')
export class AdminPackagingController {
  constructor(private packaging: PackagingService) {}

  @Get('catalogue')
  catalogue() {
    return this.packaging.listCatalogue();
  }

  @Post('catalogue')
  create(@CurrentUser() user: JwtPayload, @Body() body: unknown) {
    return this.packaging.createCatalogueItem(user.sub, body);
  }

  @Patch('catalogue/:id')
  update(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Body() body: unknown) {
    return this.packaging.updateCatalogueItem(user.sub, id, body);
  }

  @Patch('catalogue/:id/pricing')
  pricing(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Body() body: unknown) {
    return this.packaging.setPricing(user.sub, id, body);
  }

  @Get('merchants')
  merchants() {
    return this.packaging.listMerchants();
  }

  @Get('report')
  report() {
    return this.packaging.report();
  }

  @Get('transactions')
  transactions() {
    return this.packaging.transactions();
  }

  @Post('lines/:id/refund')
  refund(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Body() body: unknown) {
    return this.packaging.refundLine(user.sub, id, body);
  }
}

// A restaurant's own stock of Zana packaging and its requests for more.
@Controller('merchant/packaging')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('MERCHANT')
export class MerchantPackagingStockController {
  constructor(private stock: PackagingStockService) {}

  @Get('stock')
  list(@CurrentUser() user: JwtPayload) {
    return this.stock.restaurantStock(user.sub);
  }

  @Get('requests')
  requests(@CurrentUser() user: JwtPayload) {
    return this.stock.restaurantRequests(user.sub);
  }

  @Post('requests')
  create(@CurrentUser() user: JwtPayload, @Body() body: unknown) {
    return this.stock.createRequest(user.sub, body);
  }

  @Post('requests/:id/submit')
  submit(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Body() body: unknown) {
    return this.stock.submitRequest(user.sub, id, body);
  }

  @Post('requests/:id/cancel')
  cancel(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.stock.cancelOwnRequest(user.sub, id);
  }

  @Post('requests/:id/receive')
  receive(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Body() body: unknown) {
    return this.stock.receiveDelivery(user.sub, id, body);
  }

  @Post('counts')
  count(@CurrentUser() user: JwtPayload, @Body() body: unknown) {
    return this.stock.recordCount(user.sub, body);
  }

  @Post('damaged')
  damaged(@CurrentUser() user: JwtPayload, @Body() body: unknown) {
    return this.stock.reportDamaged(user.sub, body);
  }
}

// RolesGuard: inventory writes need Inventory Manager, request writes need
// Operations; ADMIN can do both.
@Controller('admin/packaging')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'STAFF')
export class AdminPackagingStockController {
  constructor(private stock: PackagingStockService) {}

  @Get('overview')
  overview() {
    return this.stock.overview();
  }

  @Get('inventory')
  inventory() {
    return this.stock.inventory();
  }

  @Get('inventory/movements')
  movements(@Query('locationKey') locationKey?: string, @Query('packagingId') packagingId?: string) {
    return this.stock.movements({ locationKey, packagingId });
  }

  @Post('inventory/receipts')
  receipt(@CurrentUser() user: JwtPayload, @Body() body: unknown) {
    return this.stock.receiveStock(user.sub, body);
  }

  @Post('inventory/adjustments')
  adjustment(@CurrentUser() user: JwtPayload, @Body() body: unknown) {
    return this.stock.adjustStock(user.sub, body);
  }

  @Patch('inventory/levels')
  levels(@CurrentUser() user: JwtPayload, @Body() body: unknown) {
    return this.stock.setLevels(user.sub, body);
  }

  @Get('requests')
  requests(@Query('status') status?: string) {
    return this.stock.listRequests(status);
  }

  @Post('requests/:id/approve')
  approve(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Body() body: unknown) {
    return this.stock.approve(user.sub, id, body);
  }

  @Post('requests/:id/reject')
  reject(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Body() body: unknown) {
    return this.stock.reject(user.sub, id, body);
  }

  @Post('requests/:id/prepare')
  prepare(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.stock.prepare(user.sub, id);
  }

  @Post('requests/:id/dispatch')
  dispatch(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.stock.dispatch(user.sub, id);
  }

  @Post('requests/:id/cancel')
  cancel(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Body() body: unknown) {
    return this.stock.cancel(user.sub, id, body);
  }

  @Post('requests/:id/close')
  close(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Body() body: unknown) {
    return this.stock.closeShort(user.sub, id, body);
  }
}

// Confirming the type decides who receives packaging money: ADMIN only.
@Controller('admin/merchants')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminBusinessTypeController {
  constructor(private packaging: PackagingService) {}

  @Patch(':id/packaging-checkout')
  charging(@CurrentUser() admin: JwtPayload, @Param('id') id: string, @Body() body: unknown) {
    return this.packaging.setCharging(admin.sub, id, body);
  }

  @Patch(':id/business-type')
  confirm(@CurrentUser() admin: JwtPayload, @Param('id') id: string, @Body() body: unknown) {
    return this.packaging.confirmBusinessType(admin.sub, id, body);
  }
}
