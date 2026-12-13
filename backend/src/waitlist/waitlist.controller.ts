import { Body, Controller, Delete, Get, GoneException, Param, Post, Put, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, RolesGuard, Roles } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { WaitlistService } from './waitlist.service';

@Controller('waitlist')
export class WaitlistController {
  constructor(private readonly waitlist: WaitlistService) {}

  @Get('count')
  count() { return this.waitlist.count(); }

  // The legacy phone-only waitlist has been retired. All new waitlist
  // registrations must create a normal, verified Zana customer account.
  @Post()
  join() {
    throw new GoneException('Waitlist registration now uses your normal Zana customer account. Visit https://app.zanaride.rw/signup.');
  }
}

// ADMIN only (STAFF are excluded).
@Controller('admin/waitlist-exemptions')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminWaitlistController {
  constructor(private readonly waitlist: WaitlistService) {}

  @Get()
  list() { return this.waitlist.listExempt(); }

  // identifier: phone (+250…), email, publicId or user id
  @Put()
  grant(@CurrentUser() admin: JwtPayload, @Body() body: { identifier: string; note?: string }) {
    return this.waitlist.setExempt(admin.sub, body?.identifier, true, body?.note);
  }

  @Delete(':identifier')
  revoke(@CurrentUser() admin: JwtPayload, @Param('identifier') identifier: string) {
    return this.waitlist.setExempt(admin.sub, identifier, false);
  }
}
