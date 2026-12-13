import { Body, Controller, Get, Param, Patch, Post, Put, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, RolesGuard, Roles } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { PackagingService } from './packaging.service';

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
}

// Confirming the type decides who receives packaging money: ADMIN only.
@Controller('admin/merchants')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminBusinessTypeController {
  constructor(private packaging: PackagingService) {}

  @Patch(':id/business-type')
  confirm(@CurrentUser() admin: JwtPayload, @Param('id') id: string, @Body() body: unknown) {
    return this.packaging.confirmBusinessType(admin.sub, id, body);
  }
}
