import { BadRequestException, Injectable } from '@nestjs/common';
import { randomBytes, randomInt, scryptSync, timingSafeEqual, createHash } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { FinanceControlService } from '../finance/finance-control.service';
import { EmailService } from '../email/email.service';

const hashPin = (pin: string, salt = randomBytes(16).toString('hex')) =>
  `s1$${salt}$${scryptSync(pin, salt, 32).toString('hex')}`;
const samePin = (pin: string, stored: string) => {
  const [v, salt, hash] = stored.split('$');
  if (v !== 's1' || !salt || !hash) return false;
  const a = scryptSync(pin, salt, 32), b = Buffer.from(hash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
};
const codeHash = (userId: string, code: string) => createHash('sha256').update(`${userId}:${code}`).digest('hex');

/** The account holder's own 6-digit PIN protects every wallet withdrawal. Stored only as a salted hash. */
@Injectable()
export class WithdrawalSecurityService {
  constructor(private prisma: PrismaService, private control: FinanceControlService, private email: EmailService) {}

  private validate(pin: unknown): string {
    const p = String(pin ?? '');
    if (!/^\d{6}$/.test(p)) throw new BadRequestException('PIN_MUST_BE_6_DIGITS');
    if (/^(\d)\1{5}$/.test(p) || '0123456789'.includes(p) || '9876543210'.includes(p)) throw new BadRequestException('PIN_TOO_SIMPLE');
    return p;
  }

  async status(userId: string) {
    const [row, wallet, cfg] = await Promise.all([
      this.prisma.withdrawalPin.findUnique({ where: { userId } }),
      this.prisma.wallet.findUnique({ where: { userId }, select: { withdrawalFrozen: true } }),
      this.control.getConfig(),
    ]);
    const now = Date.now();
    return {
      hasPin: Boolean(row),
      lockedUntil: row?.lockedUntil && +row.lockedUntil > now ? row.lockedUntil : null,
      cooldownUntil: row?.cooldownUntil && +row.cooldownUntil > now ? row.cooldownUntil : null,
      frozen: Boolean(wallet?.withdrawalFrozen),
      fee: cfg.withdrawalFeeTotal,
    };
  }

  /** Throws unless `pin` is correct. Counts failures and locks after too many. */
  async verifyOrThrow(userId: string, pin?: string) {
    const row = await this.prisma.withdrawalPin.findUnique({ where: { userId } });
    if (!row) throw new BadRequestException('WITHDRAWAL_PIN_NOT_SET');
    const cfg = await this.control.getConfig();
    const now = new Date();
    if (row.lockedUntil && row.lockedUntil > now) throw new BadRequestException(`WITHDRAWAL_PIN_LOCKED:${Math.ceil((+row.lockedUntil - +now) / 60000)}`);
    if (row.cooldownUntil && row.cooldownUntil > now) throw new BadRequestException(`WITHDRAWAL_PIN_COOLDOWN:${Math.ceil((+row.cooldownUntil - +now) / 3600000)}`);
    if (!/^\d{6}$/.test(String(pin ?? '')) || !samePin(String(pin), row.pinHash)) {
      const attempts = row.failedAttempts + 1;
      const lock = attempts >= cfg.pinMaxAttempts;
      await this.prisma.withdrawalPin.update({ where: { userId }, data: { failedAttempts: lock ? 0 : attempts, lockedUntil: lock ? new Date(Date.now() + cfg.pinLockMinutes * 60000) : null } });
      await this.control.audit(userId, lock ? 'WITHDRAWAL_PIN_LOCKED' : 'WITHDRAWAL_PIN_FAILED', 'WithdrawalPin', userId, null, { attempts });
      throw new BadRequestException(lock ? `WITHDRAWAL_PIN_LOCKED:${cfg.pinLockMinutes}` : `WITHDRAWAL_PIN_INVALID:${cfg.pinMaxAttempts - attempts}`);
    }
    if (row.failedAttempts > 0) await this.prisma.withdrawalPin.update({ where: { userId }, data: { failedAttempts: 0 } });
  }

  async setPin(userId: string, pin: string, currentPin?: string) {
    const p = this.validate(pin);
    const existing = await this.prisma.withdrawalPin.findUnique({ where: { userId } });
    if (existing) await this.verifyOrThrow(userId, currentPin);
    const pinHash = hashPin(p);
    await this.prisma.withdrawalPin.upsert({ where: { userId }, update: { pinHash, failedAttempts: 0, lockedUntil: null }, create: { userId, pinHash } });
    await this.control.audit(userId, existing ? 'WITHDRAWAL_PIN_CHANGED' : 'WITHDRAWAL_PIN_SET', 'WithdrawalPin', userId);
    return { ok: true };
  }

  /** Forgot PIN: emailed one-time code, valid 15 minutes. */
  async requestReset(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true, firstName: true } });
    if (!user?.email) throw new BadRequestException('EMAIL_REQUIRED_FOR_PIN_RESET');
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.prisma.withdrawalPin.upsert({
      where: { userId },
      update: { resetCodeHash: codeHash(userId, code), resetExpiresAt: new Date(Date.now() + 15 * 60000) },
      create: { userId, pinHash: 'none$', resetCodeHash: codeHash(userId, code), resetExpiresAt: new Date(Date.now() + 15 * 60000) },
    });
    await this.email.send(user.email, 'Your Zana withdrawal PIN reset code', `<p>Hi${user.firstName ? ' ' + user.firstName : ''},</p><p>Your code to reset your withdrawal PIN is <b style="font-size:20px;letter-spacing:3px">${code}</b>. It works for 15 minutes.</p><p>Did not ask for this? Ignore this email. Nobody can withdraw without your PIN.</p>`);
    await this.control.audit(userId, 'WITHDRAWAL_PIN_RESET_REQUESTED', 'WithdrawalPin', userId);
    return { ok: true };
  }

  async confirmReset(userId: string, code: string, newPin: string) {
    const p = this.validate(newPin);
    const cfg = await this.control.getConfig();
    const row = await this.prisma.withdrawalPin.findUnique({ where: { userId } });
    if (!row?.resetCodeHash || !row.resetExpiresAt || row.resetExpiresAt < new Date()) throw new BadRequestException('RESET_CODE_EXPIRED');
    if (row.resetCodeHash !== codeHash(userId, String(code ?? '').trim())) {
      await this.control.audit(userId, 'WITHDRAWAL_PIN_RESET_BAD_CODE', 'WithdrawalPin', userId);
      throw new BadRequestException('RESET_CODE_INVALID');
    }
    await this.prisma.withdrawalPin.update({ where: { userId }, data: {
      pinHash: hashPin(p), failedAttempts: 0, lockedUntil: null, resetCodeHash: null, resetExpiresAt: null,
      cooldownUntil: new Date(Date.now() + cfg.pinResetCooldownHours * 3600000),
    } });
    await this.control.audit(userId, 'WITHDRAWAL_PIN_RESET', 'WithdrawalPin', userId, null, { cooldownHours: cfg.pinResetCooldownHours });
    return { ok: true, cooldownHours: cfg.pinResetCooldownHours };
  }

  async setFrozen(actorId: string, userId: string, frozen: boolean, reason?: string) {
    await this.prisma.wallet.updateMany({ where: { userId }, data: { withdrawalFrozen: frozen, withdrawalFrozenReason: frozen ? (reason ?? null) : null } });
    await this.control.audit(actorId, frozen ? 'WITHDRAWALS_FROZEN' : 'WITHDRAWALS_UNFROZEN', 'Wallet', userId, null, { reason });
    return { ok: true, frozen };
  }
}
