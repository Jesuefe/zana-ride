import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, RolesGuard, Roles } from '../auth/roles.guard';
import { DeskCallsService } from './desk-calls.service';

// Not under /admin: the service decides by queue and section who may do what.
@Controller('desk-calls')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'STAFF')
export class DeskCallsController {
  constructor(private readonly svc: DeskCallsService) {}
  @Post('test') start(@Req() req: any, @Body() body: { queue?: string; label?: string }) { return this.svc.startInternal(req.user, body?.queue ?? 'INTERNAL', body?.label); }
  @Get('queue') queue(@Req() req: any) { return this.svc.queue(req.user); }
  @Get('history') history(@Req() req: any) { return this.svc.history(req.user); }
  @Get(':id/status') status(@Req() req: any, @Param('id') id: string) { return this.svc.status(req.user, id); }
  @Post(':id/answer') answer(@Req() req: any, @Param('id') id: string) { return this.svc.answer(req.user, id); }
  @Post(':id/end') end(@Req() req: any, @Param('id') id: string) { return this.svc.end(req.user, id); }
}
