import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, Roles, RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { AccountDeletionService } from './account-deletion.service';

// The customer's side. They can ask, look, and change their mind; they cannot delete anything themselves.
@Controller('users/me')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('CUSTOMER')
export class CustomerDeletionController {
  constructor(private s: AccountDeletionService) {}
  @Get('deletion-request') mine(@CurrentUser() u: JwtPayload) { return this.s.mine(u.sub); }
  @Post('deletion-request') request(@CurrentUser() u: JwtPayload, @Body() b: { reason?: string }) { return this.s.requestAsCustomer(u.sub, b?.reason); }
  @Delete('deletion-request') cancel(@CurrentUser() u: JwtPayload) { return this.s.cancelMine(u.sub); }
  // Older app versions called DELETE /users/me. It now files a request instead of deleting.
  @Delete() legacy(@CurrentUser() u: JwtPayload) { return this.s.requestAsCustomer(u.sub); }
}

// Staff side. Support files and watches; Operations pays out and deletes (the service enforces who).
@Controller('admin/deletion-requests')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'STAFF')
export class AdminDeletionController {
  constructor(private s: AccountDeletionService) {}
  @Get('count') count(@CurrentUser() u: JwtPayload) { return this.s.count(this.s.who(u)); }
  @Get() list(@CurrentUser() u: JwtPayload, @Query('status') status?: string) { return this.s.list(this.s.who(u), status); }
  @Post() create(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.s.createForCustomer(this.s.who(u), b ?? {}); }
  @Get(':id') detail(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.detail(this.s.who(u), id); }
  @Patch(':id/payout') payout(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.s.recordPayout(this.s.who(u), id, b ?? {}); }
  @Patch(':id/reject') reject(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.s.reject(this.s.who(u), id, b ?? {}); }
  @Patch(':id/complete') complete(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.complete(this.s.who(u), id); }
}
