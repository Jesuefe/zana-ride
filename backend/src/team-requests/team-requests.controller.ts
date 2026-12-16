import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, Roles, RolesGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { TeamRequestsService } from './team-requests.service';

// Every staff type can open this; the service decides what each person may see and do.
@Controller('admin/team-requests')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'STAFF')
export class TeamRequestsController {
  constructor(private s: TeamRequestsService) {}

  @Get('counts') async counts(@CurrentUser() u: JwtPayload) { return this.s.counts(await this.s.who(u)); }
  @Get('me') async me(@CurrentUser() u: JwtPayload) { const w = await this.s.who(u); return { team: w.team, support: w.support, safety: w.safety, admin: w.admin }; }
  @Get() async list(@CurrentUser() u: JwtPayload, @Query('scope') scope?: string, @Query('status') status?: string) { return this.s.list(await this.s.who(u), scope === 'raised' ? 'raised' : 'team', status); }
  @Get('chat/:chatId/linkable') async linkable(@CurrentUser() u: JwtPayload, @Param('chatId') chatId: string) { return this.s.linkable(await this.s.who(u), chatId); }
  @Get('chat/:chatId') async forChat(@CurrentUser() u: JwtPayload, @Param('chatId') chatId: string) { return this.s.forChat(await this.s.who(u), chatId); }
  @Post('chat/:chatId') async create(@CurrentUser() u: JwtPayload, @Param('chatId') chatId: string, @Body() b: any) { return this.s.create(await this.s.who(u), chatId, b ?? {}); }
  @Get(':id') async detail(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.detail(await this.s.who(u), id); }
  @Patch(':id/claim') async claim(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.claim(await this.s.who(u), id); }
  @Post(':id/messages') async post(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { body?: string; side?: string }) { return this.s.post(await this.s.who(u), id, b?.body, b?.side); }
  @Patch(':id/answer') async answer(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.s.answer(await this.s.who(u), id, b ?? {}); }
  @Patch(':id/close') async close(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.close(await this.s.who(u), id); }
}
