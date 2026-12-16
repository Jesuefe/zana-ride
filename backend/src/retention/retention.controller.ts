import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, Roles, RolesGuard } from '../auth/roles.guard';
import { RetentionService } from './retention.service';

@Controller('admin/retention')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class RetentionController {
  constructor(private s: RetentionService) {}
  @Get('overview') overview(@Query('product') p?: string) { return this.s.overview(p); }
  @Get('customers') customers(@Query() q: any) { return this.s.customers(q); }
  @Get('customers/:userId') one(@Param('userId') id: string) { return this.s.customer(id); }
}
