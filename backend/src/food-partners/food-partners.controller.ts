import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard, Roles, RolesGuard } from '../auth/roles.guard';
import { PartnerWebhookService } from './partner-webhook.service';
import { FoodPartnerApiKeyGuard, FoodPartnerSessionGuard, FoodPartnersService } from './food-partners.service';

@Controller('food-partners')
export class FoodPartnersController {
  constructor(private service: FoodPartnersService, private webhooks: PartnerWebhookService) {}

  // Signed delivery-event webhooks. Setting the URL returns a fresh signing secret (shown once).
  @Put('webhook')
  @UseGuards(FoodPartnerApiKeyGuard)
  @Throttle({ short: { limit: 2, ttl: 1000 }, long: { limit: 10, ttl: 60000 } })
  setWebhook(@Req() req: any, @Body() body: { url: string }) { return this.webhooks.configure(req.foodPartner.id, String(body?.url || '')); }

  @Delete('webhook')
  @UseGuards(FoodPartnerApiKeyGuard)
  clearWebhook(@Req() req: any) { return this.webhooks.disable(req.foodPartner.id); }

  @Post('webhook/test')
  @UseGuards(FoodPartnerApiKeyGuard)
  @Throttle({ short: { limit: 1, ttl: 1000 }, long: { limit: 6, ttl: 60000 } })
  testWebhook(@Req() req: any) { return this.webhooks.sendTest(req.foodPartner.id); }

  @Get('webhook/events')
  @UseGuards(FoodPartnerApiKeyGuard)
  webhookEvents(@Req() req: any) { return this.webhooks.recent(req.foodPartner.id); }

  @Post('register')
  @Throttle({ short: { limit: 2, ttl: 1000 }, long: { limit: 5, ttl: 60000 } })
  register(@Body() body: { businessName: string; email: string; phone: string; password: string; contactName?: string }) {
    return this.service.registerPortalAccount(body);
  }

  @Post('quote')
  @UseGuards(FoodPartnerApiKeyGuard)
  quote(@Body() body: any) { return this.service.quote(body); }

  @Post('deliveries')
  @UseGuards(FoodPartnerApiKeyGuard)
  createDelivery(@Req() req: any, @Body() body: any) {
    return this.service.createDelivery(req.foodPartner.id, body);
  }

  @Get('wallet')
  @UseGuards(FoodPartnerApiKeyGuard)
  wallet(@Req() req: any) { return this.service.wallet(req.foodPartner.id); }

  @Get('wallet/transactions')
  @UseGuards(FoodPartnerApiKeyGuard)
  transactions(@Req() req: any) { return this.service.transactions(req.foodPartner.id); }

  @Get('deliveries/:id')
  @UseGuards(FoodPartnerApiKeyGuard)
  getDelivery(@Req() req: any, @Param('id') id: string) {
    return this.service.getDelivery(req.foodPartner.id, id);
  }

  @Post('deliveries/:id/cancel')
  @UseGuards(FoodPartnerApiKeyGuard)
  cancelDelivery(@Req() req: any, @Param('id') id: string) {
    return this.service.cancelDelivery(req.foodPartner.id, id);
  }
}

@Controller('food-partners/portal')
@UseGuards(JwtAuthGuard, FoodPartnerSessionGuard)
export class FoodPartnerPortalController {
  constructor(private service: FoodPartnersService, private webhooks: PartnerWebhookService) {}

  private active(req: any) {
    if (req.foodPartner.status !== 'ACTIVE') throw new BadRequestException('PARTNER_NOT_ACTIVE');
  }

  @Get('webhook')
  async webhookState(@Req() req: any) {
    const partner = await this.service.portalPartner(req.user.sub);
    return { webhookUrl: partner.webhookUrl ?? null, events: await this.webhooks.recent(req.foodPartner.id) };
  }

  @Put('webhook')
  @Throttle({ short: { limit: 2, ttl: 1000 }, long: { limit: 10, ttl: 60000 } })
  setWebhook(@Req() req: any, @Body() body: { url: string }) { this.active(req); return this.webhooks.configure(req.foodPartner.id, String(body?.url || '')); }

  @Delete('webhook')
  clearWebhook(@Req() req: any) { return this.webhooks.disable(req.foodPartner.id); }

  @Post('webhook/test')
  @Throttle({ short: { limit: 1, ttl: 1000 }, long: { limit: 6, ttl: 60000 } })
  testWebhook(@Req() req: any) { this.active(req); return this.webhooks.sendTest(req.foodPartner.id); }

  @Get('me')
  me(@Req() req: any) { return this.service.portalPartner(req.user.sub); }

  @Get('overview')
  overview(@Req() req: any) { return this.service.portalOverview(req.user.sub); }

  @Get('deliveries')
  deliveries(@Req() req: any, @Query('limit') limit?: string) {
    return this.service.portalDeliveries(req.user.sub, limit ? Number(limit) : 50);
  }

  @Get('wallet')
  wallet(@Req() req: any) {
    return this.service.wallet(req.foodPartner.id);
  }

  @Get('wallet/transactions')
  transactions(@Req() req: any) {
    return this.service.transactions(req.foodPartner.id);
  }

  @Post('rotate-key')
  rotateKey(@Req() req: any) {
    return this.service.portalRotateKey(req.user.sub);
  }
}

@Controller('admin/food-delivery-partners')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminFoodPartnersController {
  constructor(private service: FoodPartnersService) {}

  @Post()
  create(@Body() body: { name: string; contactEmail?: string }) {
    return this.service.createPartner(body);
  }

  @Get()
  list() { return this.service.listPartners(); }

  @Post(':id/top-ups')
  topUp(@Param('id') id: string, @Body() body: { amount: number; reference: string }) {
    return this.service.topUp(id, body.amount, body.reference);
  }

  @Post(':id/rotate-key')
  rotateKey(@Param('id') id: string) { return this.service.rotateKey(id); }

  @Patch(':id/status')
  setStatus(@Param('id') id: string, @Body() body: { status: 'ACTIVE' | 'SUSPENDED' }) {
    if (!['ACTIVE', 'SUSPENDED'].includes(body.status)) throw new BadRequestException('INVALID_PARTNER_STATUS');
    return this.service.setPartnerStatus(id, body.status);
  }
}
