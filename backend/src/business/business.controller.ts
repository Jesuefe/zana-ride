import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, RolesGuard, Roles } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { BusinessService } from './business.service';

@Controller('business')
@UseGuards(JwtAuthGuard)
export class BusinessController {
  constructor(private biz: BusinessService) {}

  // Company accounts this user may bill rides to.
  @Get('me')
  mine(@CurrentUser() user: JwtPayload) { return this.biz.myAccounts(user.sub); }

  // Managers: the company's rides for a month (back=0 this month, 1 last month…).
  @Get(':id/rides')
  rides(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Query('back') back?: string) {
    return this.biz.managerRides(user.sub, id, Number(back) || 0);
  }
}

@Controller('admin/business')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminBusinessController {
  constructor(private biz: BusinessService) {}

  @Get() list() { return this.biz.list(); }
  @Post() create(@Body() body: any) { return this.biz.create(body); }
  @Patch(':id') update(@Param('id') id: string, @Body() body: any) { return this.biz.update(id, body); }
  @Post(':id/members') addMember(@Param('id') id: string, @Body() body: any) { return this.biz.addMember(id, body); }
  @Patch('members/:memberId') updateMember(@Param('memberId') memberId: string, @Body() body: any) { return this.biz.updateMember(memberId, body); }
  @Get(':id/rides') rides(@Param('id') id: string, @Query('back') back?: string) { return this.biz.monthRides(id, Number(back) || 0); }
  @Post(':id/invoice') invoice(@Param('id') id: string, @Body() body: { back?: number; resend?: boolean }) { return this.biz.invoice(id, body?.back ?? 1, !!body?.resend); }
  @Patch('invoices/:invoiceId') paid(@Param('invoiceId') invoiceId: string, @Body() body: { paid?: boolean }) { return this.biz.markPaid(invoiceId, body?.paid !== false); }
}
