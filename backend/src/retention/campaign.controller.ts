import { Body, Controller, Get, Param, Post, Put, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, Roles, RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { CampaignService } from './campaign.service';
import { TRIGGER_LABELS } from './campaign.rules';

@Controller('admin/retention/campaigns')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class CampaignController {
  constructor(private s: CampaignService) {}
  @Get() list() { return this.s.list(); }
  @Get('triggers') triggers() { return TRIGGER_LABELS; }
  @Get('config') config() { return this.s.config(); }
  @Put('config') setConfig(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.s.setConfig(u, b); }
  @Post('starters') starters(@CurrentUser() u: JwtPayload) { return this.s.createStarters(u); }
  @Post() create(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.s.create(u, b); }
  @Put(':id') update(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.s.update(u, id, b); }
  @Get(':id/preview') preview(@Param('id') id: string) { return this.s.preview(id); }
  @Post(':id/test-send') test(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.testSend(u, id); }
}
