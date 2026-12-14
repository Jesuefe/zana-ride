import { BadRequestException, Body, Controller, Get, Param, Patch, Post, UseGuards, UseInterceptors } from '@nestjs/common';
import { AdminAuditInterceptor } from '../admin/admin-audit.interceptor';
import { JwtAuthGuard, RolesGuard, Roles } from '../auth/roles.guard';
import { MerchantService, type AdminProductInput } from './merchant.service';
import { OrdersService } from './orders.service';

// ADMIN only. One merchant at a glance, plus the actions support needs on their orders.
@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
@UseInterceptors(AdminAuditInterceptor)
export class AdminMerchantController {
  constructor(private merchants: MerchantService, private orders: OrdersService) {}

  @Get('merchants/:id/workspace')
  workspace(@Param('id') id: string) { return this.merchants.adminWorkspace(id); }

  @Post('merchants/:id/products')
  addProduct(@Param('id') id: string, @Body() b: AdminProductInput) { return this.merchants.adminCreateProduct(id, b); }

  @Patch('merchants/:id/products/:productId')
  editProduct(@Param('id') id: string, @Param('productId') productId: string, @Body() b: AdminProductInput) {
    return this.merchants.adminUpdateProduct(id, productId, b);
  }

  @Post('orders/:id/cancel')
  cancel(@Param('id') id: string, @Body() b: { reason?: string }) {
    const reason = String(b?.reason ?? '').trim();
    if (reason.length < 3) throw new BadRequestException('REASON_REQUIRED');
    return this.orders.cancelOrder(id, reason, 'ADMIN');
  }

  @Post('orders/:id/nudge')
  nudge(@Param('id') id: string) { return this.orders.nudgeMerchantAboutOrder(id); }
}
