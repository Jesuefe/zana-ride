import { BadRequestException, Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { JwtAuthGuard, Roles, RolesGuard } from '../auth/roles.guard';
import { SecurityService } from './security.service';

@Controller('admin/security')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class SecurityController {
  constructor(private s: SecurityService) {}
  @Get('overview') overview() { return this.s.overview(); }
  @Get('events') events(@Query() q: any) { return this.s.events(q); }
  @Get('blocked') blocked() { return this.s.blockedList(); }
  @Post('block') async block(@CurrentUser() u: JwtPayload, @Body() b: { ip: string; reason?: string; hours?: number }) {
    const ip = String(b?.ip || '').trim();
    if (!/^[0-9a-fA-F:.]{3,45}$/.test(ip)) throw new BadRequestException('Enter a valid IP address');
    try { await this.s.block(ip, b.reason || 'Blocked by admin', 'ADMIN', u.sub, b.hours ? Math.min(Number(b.hours), 24 * 365) * 3600_000 : undefined); }
    catch (e) { throw new BadRequestException((e as Error).message); }
    return { ok: true };
  }
  @Post('unblock') unblock(@CurrentUser() u: JwtPayload, @Body() b: { ip: string }) { return this.s.unblock(String(b?.ip || '').trim(), u.sub); }
}
