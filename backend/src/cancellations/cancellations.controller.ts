import { Body, Controller, Delete, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, Roles, RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { CancellationsService } from './cancellations.service';

@Controller('admin/cancellations')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'STAFF')
export class AdminCancellationsController {
  constructor(private s: CancellationsService) {}
  @Get() list(@CurrentUser() u: JwtPayload, @Query() q: any) { return this.s.list(this.s.who(u), q); }
  @Get('summary') summary(@CurrentUser() u: JwtPayload, @Query('days') days?: string) { return this.s.summary(this.s.who(u), days); }
  @Post('customers/:id/lift-lock') liftLock(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.s.liftRiderLock(this.s.who(u), id, b ?? {}); }
  @Post('drivers/:id/hold') hold(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.s.hold(this.s.who(u), id, b ?? {}); }
  @Delete('drivers/:id/hold') release(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.release(this.s.who(u), id); }
}
