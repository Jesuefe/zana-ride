import { BadRequestException, Body, Controller, ForbiddenException, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, RolesGuard, Roles } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { OrdersService } from './orders.service';
import { MerchantService } from './merchant.service';
import { OrderStatus } from '@prisma/client';
import { MarketsService } from '../markets/markets.service';

// Public marketplace — no auth needed to browse.
@Controller('marketplace')
export class MarketplaceController {
  constructor(private ordersService: OrdersService) {}

  @Get()
  browse(
    @Query('category') category?: string,
    @Query('lat') lat?: string,
    @Query('lng') lng?: string,
  ) {
    return this.ordersService.getMarketplace(
      category,
      lat ? Number(lat) : undefined,
      lng ? Number(lng) : undefined,
    );
  }
}

// Customer-facing order endpoints.
@Controller('orders')
@UseGuards(JwtAuthGuard)
export class CustomerOrdersController {
  constructor(
    private ordersService: OrdersService,
    private marketsService: MarketsService,
  ) {}

  @Post('promo/validate')
  validatePromo(@CurrentUser() user: JwtPayload, @Body() body: { code: string; merchantId?: string; marketId?: string; amount: number; deliveryFee: number }) {
    return this.ordersService.validatePromoCode(user.sub, body.code, body.merchantId, body.marketId, Number(body.amount), Number(body.deliveryFee));
  }

  @Post()
  create(@CurrentUser() user: JwtPayload, @Body() body: any) {
    return this.ordersService.create(user.sub, body);
  }

  @Get()
  findMine(@CurrentUser() user: JwtPayload) {
    return this.ordersService.findForCustomer(user.sub);
  }

  @Get('payment-request')
  paymentRequest(@CurrentUser() user: JwtPayload) { return this.ordersService.pendingPaymentFor(user.sub); }

  // The latest delivered order from a restaurant the customer has not rated yet.
  @Get('rating-pending')
  ratingPending(@CurrentUser() user: JwtPayload) { return this.ordersService.ratingPendingFor(user.sub); }

  @Post(':id/pay-momo')
  payMomo(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Body() body: { phone?: string; otpPinId?: string; otpPin?: string }) {
    return this.ordersService.payOrderMomo(id, user.sub, body?.phone, body?.otpPinId && body?.otpPin ? { pinId: body.otpPinId, pin: body.otpPin } : undefined);
  }

  @Get(':id')
  async findOne(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    // Previously had no ownership check at all — any authenticated
    // customer could read any other customer's order (items, total,
    // phone number via the included customer relation) just by knowing
    // the order ID. Same missing-check pattern found on cancel below and
    // on the merchant status-update endpoint — none of the three had
    // ever verified the caller actually owned the order they were
    // touching.
    const order = await this.ordersService.findById(id);
    if (order.customerId !== user.sub) {
      throw new ForbiddenException('Not your order');
    }
    return order;
  }

  @Get(':id/items/:itemId/replacement-options')
  async replacementOptions(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Param('itemId') itemId: string) {
    return this.marketsService.getReplacementProducts(user.sub, id, itemId);
  }

  @Post(':id/items/:itemId/availability-choice')
  async availabilityChoice(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() body: { action: 'REFUND' | 'REPLACE' | 'REMOVE'; replacementProductId?: string },
  ) {
    return this.marketsService.resolveUnavailableItem(user.sub, id, itemId, body.action, body.replacementProductId);
  }

  @Patch(':id/cancel')
  async cancel(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    const order = await this.ordersService.findById(id);
    if (order.customerId !== user.sub) {
      throw new ForbiddenException('Not your order');
    }
    return this.ordersService.cancelOrder(id);
  }

  @Get(':id/payment-status')
  async paymentStatus(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    const order = await this.ordersService.findById(id);
    if (order.customerId !== user.sub) {
      throw new ForbiddenException('Not your order');
    }
    return this.ordersService.checkOrderPayment(id);
  }
}

@Controller('merchant/orders')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('MERCHANT')
export class MerchantOrdersController {
  constructor(
    private ordersService: OrdersService,
    private merchantService: MerchantService,
  ) {}

  @Get()
  async findMine(@CurrentUser() user: JwtPayload) {
    const merchant = await this.merchantService.findByUserId(user.sub);
    return this.ordersService.findForMerchant(merchant.id);
  }

  @Patch(':id/status')
  async updateStatus(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() body: { status: OrderStatus; reason?: string },
  ) {
    // This was the original, explicitly-verified gap — any authenticated
    // merchant could change the status of any order at all, not just
    // their own, including triggering the automatic Delivery creation on
    // READY_FOR_PICKUP for an order they had no relationship to.
    const merchant = await this.merchantService.findByUserId(user.sub);
    const order = await this.ordersService.findById(id);
    if (order.merchantId !== merchant.id) {
      throw new ForbiddenException('Not your order');
    }
    const allowed: Record<string, string[]> = { PENDING: ['CONFIRMED', 'CANCELLED'], CONFIRMED: ['PREPARING'], PREPARING: ['READY_FOR_PICKUP'] };
    if (!allowed[order.status]?.includes(body.status)) throw new ForbiddenException('INVALID_MERCHANT_STATUS_TRANSITION');
    if (!order.paid) throw new ForbiddenException('PAYMENT_NOT_CONFIRMED');
    if (body.status === 'CANCELLED') {
      const reason = String(body.reason ?? '').trim();
      if (!reason) throw new BadRequestException('REASON_REQUIRED');
    }
    return this.ordersService.updateStatus(id, body.status, { reason: body.reason?.trim(), by: 'MERCHANT' });
  }


  @Get(':id')
  async findOne(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    const merchant = await this.merchantService.findByUserId(user.sub);
    return this.ordersService.findForMerchantById(merchant.id, id);
  }

  @Get('history')
  async history(@CurrentUser() user: JwtPayload) {
    const merchant = await this.merchantService.findByUserId(user.sub);
    return this.ordersService.merchantHistory(merchant.id);
  }

  @Get('stats')
  async stats(@CurrentUser() user: JwtPayload) {
    const merchant = await this.merchantService.findByUserId(user.sub);
    return this.ordersService.merchantStats(merchant.id);
  }
}

