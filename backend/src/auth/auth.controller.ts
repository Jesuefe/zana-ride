import { Body, Controller, Delete, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { DeviceLoginDto, RequestOtpDto, VerifyOtpDto } from './dto/otp.dto';
import { RecoverAdminDto } from './dto/password-auth.dto';
import { RegisterDto, LoginDto, RegisterDriverDto } from './dto/password-auth.dto';
import { JwtAuthGuard } from './roles.guard';
import { CurrentUser } from './current-user.decorator';
import type { JwtPayload } from './jwt.strategy';

@Controller('auth')
export class AuthController {
  constructor(private authService: AuthService) {}

  // Sign in from a device the person chose to trust: no code needed.
  @Post('device-login')
  @Throttle({ short: { limit: 3, ttl: 1000 }, long: { limit: 10, ttl: 60000 } })
  deviceLogin(@Body() dto: DeviceLoginDto) {
    return this.authService.deviceLogin(dto.phone, dto.deviceToken);
  }

  // ── Sign in with Google ─────────────────────────────────────────────────
  @Post('google')
  @Throttle({ short: { limit: 3, ttl: 1000 }, long: { limit: 20, ttl: 60000 } })
  google(@Body() body: { idToken: string; rememberDevice?: boolean; deviceLabel?: string }, @Req() req: any) {
    return this.authService.googleSignIn(body?.idToken, { remember: body?.rememberDevice !== false, label: typeof body?.deviceLabel === 'string' ? body.deviceLabel : undefined, userAgent: req?.headers?.['user-agent'], ip: req?.ip });
  }

  @Post('google/phone')
  @Throttle({ short: { limit: 2, ttl: 1000 }, long: { limit: 6, ttl: 60000 } })
  googlePhone(@Body() body: { signupToken: string; phone: string }) {
    return this.authService.googleSendPhoneCode(body?.signupToken, body?.phone);
  }

  @Post('google/complete')
  @Throttle({ short: { limit: 2, ttl: 1000 }, long: { limit: 10, ttl: 60000 } })
  googleComplete(@Body() body: { signupToken: string; phone: string; code: string; confirmedAdult?: boolean; marketingConsent?: boolean; deviceLabel?: string }, @Req() req: any) {
    return this.authService.googleComplete(body?.signupToken, body?.phone, body?.code, { confirmedAdult: body?.confirmedAdult, marketingConsent: body?.marketingConsent }, { remember: true, label: typeof body?.deviceLabel === 'string' ? body.deviceLabel : undefined, userAgent: req?.headers?.['user-agent'], ip: req?.ip });
  }

  @Get('devices')
  @UseGuards(JwtAuthGuard)
  devices(@CurrentUser() user: JwtPayload) {
    return this.authService.listTrustedDevices(user.sub);
  }

  @Delete('devices/:id')
  @UseGuards(JwtAuthGuard)
  revokeDevice(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.authService.revokeTrustedDevice(user.sub, id);
  }

  @Post('devices/revoke-all')
  @UseGuards(JwtAuthGuard)
  revokeAllDevices(@CurrentUser() user: JwtPayload) {
    return this.authService.revokeAllTrustedDevices(user.sub);
  }

  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post('verify-phone')
  @UseGuards(JwtAuthGuard)
  verifyPhone(@CurrentUser() user: JwtPayload, @Body() body: { code: string }) {
    return this.authService.verifyPhone(user.sub, body.code);
  }

  @Post('resend-verification')
  @UseGuards(JwtAuthGuard)
  resendVerification(@CurrentUser() user: JwtPayload, @Body() body: { email?: boolean }) {
    return this.authService.resendVerification(user.sub, body.email);
  }

  @Post('register-driver')
  registerDriver(@Body() dto: RegisterDriverDto) {
    return this.authService.registerDriver(dto);
  }

  // Emergency admin bootstrap. This endpoint is inert unless
  // ADMIN_RECOVERY_SECRET is configured in the server environment.
  // Remove that environment variable immediately after successful recovery.
  @Post('admin/recover')
  recoverAdmin(@Body() dto: RecoverAdminDto) {
    return this.authService.recoverAdmin(dto);
  }

  @Post('login')
  @Throttle({ short: { limit: 3, ttl: 1000 }, long: { limit: 10, ttl: 60000 } })
  login(@Body() dto: LoginDto, @Req() req: any) {
    return this.authService.login(dto.identifier, dto.password, {
      remember: dto.rememberDevice === true,
      label: dto.deviceLabel,
      userAgent: req?.headers?.['user-agent'],
      ip: req?.ip,
    });
  }

  // Administrator TOTP setup uses a short-lived, one-time opaque token returned
  // after the password has been verified. It is not a normal API session token.
  @Post('admin/2fa/setup')
  startAdminTotpSetup(@Body() body: { setupToken: string }) {
    return this.authService.startAdminTotpSetup(body.setupToken);
  }

  @Post('admin/2fa/enable')
  enableAdminTotp(@Body() body: { setupToken: string; code: string }) {
    return this.authService.enableAdminTotp(body.setupToken, body.code);
  }

  @Post('admin/2fa/verify-login')
  verifyAdminTotpLogin(@Body() body: { challengeToken: string; code: string }) {
    return this.authService.verifyAdminTotpLogin(body.challengeToken, body.code);
  }

  @Post('register-merchant')
  registerMerchant(@Body() body: { token: string; email: string; password: string; businessName: string; category: string; phone: string; businessCertificateBase64?: string }) {
    return this.authService.registerMerchantViaInvite(body.token, body);
  }

  // Open self-service onboarding. All new stores remain pending until reviewed.
  @Post('register-merchant-public')
  registerMerchantPublic(@Body() body: { email: string; password: string; businessName: string; category: string; phone: string; contactName?: string; branch?: string; whatsappPhone?: string; businessAddress?: string; businessLat?: number; businessLng?: number; locationPhotoBase64?: string; businessCertificateBase64?: string }) {
    return this.authService.registerMerchantPublic(body);
  }


  // ── Forgotten password ────────────────────────────────────────────────────

  @Post('password/forgot')
  forgotPassword(@Body() body: { identifier: string }, @Query('lookup') lookup?: string) {
    if (lookup === 'true') {
      return this.authService.lookupPasswordReset(body.identifier);
    }
    return this.authService.requestPasswordReset(body.identifier);
  }

  // Account check used by the customer app before it sends a code. Returns
  // only whether a recoverable account exists plus a masked email.
  @Post('password/lookup')
  lookupPassword(@Body() body: { identifier: string }) {
    return this.authService.lookupPasswordReset(String(body?.identifier ?? ''));
  }

  @Post('password/reset')
  resetPassword(@Body() body: { identifier: string; code: string; password: string }) {
    return this.authService.resetPassword(body.identifier, body.code, body.password);
  }

  @Post('password/change')
  @UseGuards(JwtAuthGuard)
  changePassword(
    @CurrentUser() user: JwtPayload,
    @Body() body: { currentPassword: string; newPassword: string },
  ) {
    return this.authService.changePassword(user.sub, body.currentPassword, body.newPassword);
  }
}
