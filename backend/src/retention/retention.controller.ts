import { Body, Controller, Get, Param, Put, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { JwtAuthGuard, Roles, RolesGuard } from '../auth/roles.guard';
import { RetentionService } from './retention.service';

@Controller('admin/retention')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class RetentionController {
  constructor(private s: RetentionService) {}
  @Get('overview') overview(@Query('product') p?: string) { return this.s.overview(p); }
  @Get('customers') customers(@Query() q: any) { return this.s.customers(q); }
  @Get('tiers') tiers() { return this.s.getTiers(); }
  @Put('tiers') setTiers(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.s.setTiers(u.sub, b); }
  @Get('customers/:userId') one(@Param('userId') id: string) { return this.s.customer(id); }
}
