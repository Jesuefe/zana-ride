import { Body, Controller, Get, Param, Post, Res, UseGuards, UseInterceptors } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard, RolesGuard, Roles } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { AdminAuditInterceptor } from './admin-audit.interceptor';
import { AssistedOnboardingService } from './assisted-onboarding.service';

@Controller('admin/onboarding')
@UseGuards(JwtAuthGuard, RolesGuard)
@UseInterceptors(AdminAuditInterceptor)
@Roles('ADMIN', 'STAFF')
export class AssistedOnboardingController {
  constructor(private assisted: AssistedOnboardingService) {}

  @Get('pending/driver')
  pendingDrivers() { return this.assisted.pending('DRIVER'); }

  @Get('pending/merchant')
  pendingMerchants() { return this.assisted.pending('MERCHANT'); }

  @Get('driver/:userId')
  driver(@Param('userId') userId: string) { return this.assisted.driverChecklist(userId); }

  @Post('driver/:userId/documents')
  uploadDriver(@CurrentUser() actor: JwtPayload, @Param('userId') userId: string, @Body() body: { label?: string; imageBase64?: string; expiresAt?: string }) {
    return this.assisted.uploadDriverFile(actor.sub, userId, body);
  }

  @Get('merchant/:userId')
  merchant(@Param('userId') userId: string) { return this.assisted.merchantChecklist(userId); }

  @Post('merchant/:userId/documents')
  uploadMerchant(@CurrentUser() actor: JwtPayload, @Param('userId') userId: string, @Body() body: { label?: string; imageBase64?: string }) {
    return this.assisted.uploadMerchantFile(actor.sub, userId, body);
  }

  @Get('merchant/:userId/file/:slot')
  async merchantFile(@CurrentUser() actor: JwtPayload, @Param('userId') userId: string, @Param('slot') slot: string, @Res() res: Response) {
    const file = await this.assisted.readMerchantFile(actor.sub, userId, slot);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(file.data);
  }
}
