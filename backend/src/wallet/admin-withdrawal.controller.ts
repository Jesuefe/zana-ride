import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, RolesGuard, Roles } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { WithdrawalSecurityService } from './withdrawal-security.service';

// Admin can freeze or unfreeze withdrawals for a fraud review. Admin never sees or enters a user's PIN.
@Controller('admin/withdrawals')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminWithdrawalController {
  constructor(private security: WithdrawalSecurityService) {}

  @Post('freeze')
  freeze(@CurrentUser() u: JwtPayload, @Body() b: { userId: string; frozen: boolean; reason?: string }) {
    return this.security.setFrozen(u.sub, b.userId, Boolean(b.frozen), b.reason);
  }
}
