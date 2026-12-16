import { Body, Controller, Get, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, Roles, RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { SupportCrmService } from './support-crm.service';
import { GoodwillService } from './goodwill.service';

@Controller('admin/support/crm')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'STAFF')
export class AdminSupportCrmController {
  constructor(private s: SupportCrmService, private g: GoodwillService) {}

  @Get('goodwill/config') async gwConfig() { return this.g.config(); }
  @Put('goodwill/config') async setGwConfig(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.g.setConfig(await this.s.agent(u), b); }
  @Get('customers/:id/card') async card(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.g.card(await this.s.agent(u), id); }
  @Post(':id/goodwill') async goodwill(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.g.give(await this.s.agent(u), id, b ?? {}); }

  @Get('me') async me(@CurrentUser() u: JwtPayload) { return this.s.agent(u); }
  @Get('sla') async sla() { return this.s.slaConfig(); }
  @Put('sla') async setSla(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.s.setSlaConfig(await this.s.agent(u), b); }
  @Get('team') async team() { return this.s.team(); }
  @Patch('team/:userId') async setAgent(@CurrentUser() u: JwtPayload, @Param('userId') id: string, @Body() b: any) { return this.s.setAgent(await this.s.agent(u), id, b ?? {}); }
  @Get('macros') async macros(@Query('all') all?: string) { return this.s.macros(all === '1'); }
  @Post('macros') async addMacro(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.s.saveMacro(await this.s.agent(u), null, b ?? {}); }
  @Patch('macros/:id') async editMacro(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.s.saveMacro(await this.s.agent(u), id, b ?? {}); }
  @Get('customers') async customers(@Query('search') q = '') { return this.s.customers(q); }
  @Get('customers/:id/cases') async cases(@Param('id') id: string) { return this.s.customerCases(id); }
  @Get('report') async report(@Query('days') days?: string) { return this.s.report(days); }

  @Get(':id') async detail(@Param('id') id: string) { return this.s.detail(id); }
  @Post(':id/escalate') async escalate(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.s.escalate(await this.s.agent(u), id, b ?? {}); }
  @Post(':id/deescalate') async deescalate(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { note?: string }) { return this.s.deescalate(await this.s.agent(u), id, b?.note); }
  @Post(':id/assign') async assign(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { staffId?: string }) { return this.s.assign(await this.s.agent(u), id, b?.staffId); }
  @Patch(':id/tags') async tags(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { tags?: unknown }) { return this.s.setTags(await this.s.agent(u), id, b?.tags); }
}

@Controller('support/chats')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('CUSTOMER', 'MERCHANT', 'DRIVER')
export class CustomerSupportRatingController {
  constructor(private s: SupportCrmService) {}
  @Post(':id/rating') async rate(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { score?: number; comment?: string }) { return this.s.rate(u.sub, id, b ?? {}); }
}
