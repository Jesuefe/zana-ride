import { BadRequestException, Body, Controller, Delete, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { WalletService } from './wallet.service';
import { WithdrawalSecurityService } from './withdrawal-security.service';
import { TopUpRefundService } from './topup-refund.service';
import { PrismaService } from '../prisma/prisma.service';
import { loadFinanceConfig } from '../finance/finance-control.service';

@Controller('wallet')
@UseGuards(JwtAuthGuard)
export class WalletController {
  constructor(private walletService: WalletService, private security_: WithdrawalSecurityService, private refunds: TopUpRefundService, private prisma: PrismaService) {}

  @Get('me')
  me(@CurrentUser() user: JwtPayload) {
    return this.walletService.findByUserId(user.sub);
  }

  // Real mobile money top-up via WooshPay.
  @Post('top-up/momo')
  initiateMomoTopUp(@CurrentUser() user: JwtPayload, @Body() body: { amount: number; phone: string; otpPinId?: string; otpPin?: string }) {
    // Customers may top up from any supported mobile-money number.
    // Payouts remain restricted to the account's registered number.
    return this.walletService.initiateTopUp(user.sub, body.phone, body.amount, { pinId: body.otpPinId, pin: body.otpPin });
  }

  @Get('top-up/momo/:ref/status')
  checkMomoTopUpStatus(@CurrentUser() user: JwtPayload, @Param('ref') ref: string) {
    return this.walletService.checkTopUpStatus(user.sub, ref);
  }

  // Same real Eversend flow as the top-up above, just clearing commission
  // debt directly instead of crediting the wallet. The amount is computed
  // server-side from the driver's actual unpaid debt — never accepted
  // from the client, so there's no way to request settling an arbitrary
  // amount.
  @Post('settle-debt')
  initiateDebtSettlement(@CurrentUser() user: JwtPayload, @Body() body: { phone: string; otpPinId?: string; otpPin?: string }) {
    return this.walletService.initiateDebtSettlement(user.sub, body.phone, { pinId: body.otpPinId, pin: body.otpPin });
  }

  @Get('settle-debt/:ref/status')
  checkDebtSettlementStatus(@CurrentUser() user: JwtPayload, @Param('ref') ref: string) {
    return this.walletService.checkDebtSettlementStatus(user.sub, ref);
  }

  @Post('withdraw')
  async withdraw(
    @CurrentUser() user: JwtPayload,
    @Body() body: { amount: number; pin?: string },
  ) {
    // Previously accepted an arbitrary destination phone number from the
    // client with no check it belonged to the account — meaning a
    // compromised account could be drained to an attacker's own MoMo
    // number. The service now always withdraws to the account's own
    // registered number, looked up server-side.
    return this.walletService.withdraw(user.sub, body.amount, body.pin);
  }

  // Full wallet history for the history screens (the /me call only returns the latest 20).
  @Get('history')
  async history(@CurrentUser() user: JwtPayload, @Query('limit') limit?: string, @Query('before') before?: string) {
    const wallet = await this.prisma.wallet.findUnique({ where: { userId: user.sub }, select: { id: true } });
    if (!wallet) return [];
    return this.prisma.walletTransaction.findMany({
      where: { walletId: wallet.id, ...(before ? { createdAt: { lt: new Date(before) } } : {}) },
      orderBy: { createdAt: 'desc' }, take: Math.min(Number(limit) || 50, 100),
      select: { id: true, amount: true, fee: true, balanceAfter: true, reference: true, description: true, status: true, createdAt: true },
    });
  }

  // ── Saved mobile-money numbers for top-ups (max 2) ──
  @Get('saved-numbers')
  savedNumbers(@CurrentUser() user: JwtPayload) {
    return this.prisma.savedMomoNumber.findMany({ where: { userId: user.sub }, orderBy: { createdAt: 'asc' }, select: { id: true, phone: true } });
  }

  @Post('saved-numbers')
  async addSavedNumber(@CurrentUser() user: JwtPayload, @Body() body: { phone: string }) {
    let digits = String(body?.phone ?? '').replace(/\D/g, '');
    if (digits.startsWith('0') && digits.length === 10) digits = '250' + digits.slice(1);
    else if (digits.length === 9 && digits.startsWith('7')) digits = '250' + digits;
    if (digits.length < 9 || digits.length > 15) throw new BadRequestException('INVALID_MOBILE_MONEY_NUMBER');
    const phone = '+' + digits;
    const existing = await this.prisma.savedMomoNumber.findMany({ where: { userId: user.sub } });
    if (existing.some(n => n.phone === phone)) return existing.find(n => n.phone === phone);
    if (existing.length >= 2) throw new BadRequestException('SAVED_NUMBER_LIMIT_REACHED');
    return this.prisma.savedMomoNumber.create({ data: { userId: user.sub, phone }, select: { id: true, phone: true } });
  }

  @Delete('saved-numbers/:id')
  async removeSavedNumber(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    await this.prisma.savedMomoNumber.deleteMany({ where: { id, userId: user.sub } });
    return { ok: true };
  }

  /** What the apps need to show the service charge before a customer confirms a wallet purchase. */
  @Get('service-charge')
  async serviceCharge() {
    const cfg = await loadFinanceConfig(this.prisma);
    return { enabled: cfg.walletServiceChargeEnabled, percent: cfg.walletServiceChargePercent };
  }

  // ── Top-up refunds ──
  @Get('refunds/eligible')
  refundsEligible(@CurrentUser() user: JwtPayload) { return this.refunds.eligible(user.sub); }

  @Get('refunds')
  refundsMine(@CurrentUser() user: JwtPayload) { return this.refunds.mine(user.sub); }

  @Post('refunds')
  refundRequest(@CurrentUser() user: JwtPayload, @Body() body: { walletTxId: string; reason?: string }) {
    return this.refunds.request(user.sub, body.walletTxId, body.reason);
  }

  // ── Withdrawal PIN (the account holder's own 6-digit PIN) ──
  @Get('withdrawal-security')
  security(@CurrentUser() user: JwtPayload) { return this.security_.status(user.sub); }

  @Post('withdrawal-pin')
  setPin(@CurrentUser() user: JwtPayload, @Body() body: { pin: string; currentPin?: string }) {
    return this.security_.setPin(user.sub, body.pin, body.currentPin);
  }

  @Post('withdrawal-pin/reset-request')
  resetRequest(@CurrentUser() user: JwtPayload) { return this.security_.requestReset(user.sub); }

  @Post('withdrawal-pin/reset-confirm')
  resetConfirm(@CurrentUser() user: JwtPayload, @Body() body: { code: string; pin: string }) {
    return this.security_.confirmReset(user.sub, body.code, body.pin);
  }

}