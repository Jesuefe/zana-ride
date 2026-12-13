import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { UsersService } from './users.service';
import { PrismaService } from '../prisma/prisma.service';

@Controller('users')
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(private usersService: UsersService, private prisma: PrismaService) {}

  // Trusted contact that receives an SMS when this user triggers SOS.
  // Previously the apps only kept it in the browser's localStorage, so the
  // backend never knew about it and no contact was ever alerted.
  @Get('me/emergency-contact')
  async getEmergencyContact(@CurrentUser() user: JwtPayload) {
    const u = await this.prisma.user.findUnique({ where: { id: user.sub }, select: { emergencyContactName: true, emergencyContactPhone: true, emergencyContactEmail: true } });
    return { contact: u?.emergencyContactPhone ? { name: u.emergencyContactName ?? '', phone: u.emergencyContactPhone, email: u.emergencyContactEmail ?? '' } : null };
  }

  @Post('me/emergency-contact')
  async setEmergencyContact(@CurrentUser() user: JwtPayload, @Body() body: { name?: string; phone?: string; email?: string }) {
    const name = String(body?.name ?? '').trim().slice(0, 80);
    const digits = String(body?.phone ?? '').replace(/[^\d+]/g, '');
    if (!name) throw new BadRequestException('CONTACT_NAME_REQUIRED');
    const bare = digits.replace(/^\+/, '');
    if (bare.length < 9 || bare.length > 15) throw new BadRequestException('VALID_CONTACT_PHONE_REQUIRED');
    // Local Rwandan numbers (07…) are normalised to +2507…
    const phone = digits.startsWith('+') ? digits : bare.startsWith('250') ? `+${bare}` : bare.startsWith('0') ? `+250${bare.slice(1)}` : `+${bare}`;
    const email = String(body?.email ?? '').trim().toLowerCase().slice(0, 120);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new BadRequestException('VALID_CONTACT_EMAIL_REQUIRED');
    await this.prisma.user.update({ where: { id: user.sub }, data: { emergencyContactName: name, emergencyContactPhone: phone, emergencyContactEmail: email || null } });
    return { name, phone, email };
  }

  @Delete('me/emergency-contact')
  async clearEmergencyContact(@CurrentUser() user: JwtPayload) {
    await this.prisma.user.update({ where: { id: user.sub }, data: { emergencyContactName: null, emergencyContactPhone: null, emergencyContactEmail: null } });
    return { removed: true };
  }

  @Get('me')
  me(@CurrentUser() user: JwtPayload) {
    return this.usersService.findById(user.sub);
  }

  @Get('me/prelaunch')
  prelaunchProfile(@CurrentUser() user: JwtPayload) {
    return this.usersService.findPrelaunchProfile(user.sub);
  }

  @Patch('me/prelaunch')
  updatePrelaunchProfile(@CurrentUser() user: JwtPayload, @Body() body: { email?: string; marketingConsent?: boolean }) {
    return this.usersService.updatePrelaunchProfile(user.sub, body);
  }

  @Patch('me')
  update(@CurrentUser() user: JwtPayload, @Body() body: { firstName?: string; lastName?: string; email?: string }) {
    return this.usersService.updateProfile(user.sub, body);
  }

  @Delete('me')
  deleteMe(@CurrentUser() user: JwtPayload) {
    return this.usersService.deleteAccount(user.sub);
  }

  @Patch('language')
  updateLanguage(@CurrentUser() user: JwtPayload, @Body() body: { language: string }) {
    return this.usersService.updateLanguage(user.sub, body.language);
  }

  @Get('saved-places')
  getSavedPlaces(@CurrentUser() user: JwtPayload) {
    return this.usersService.getSavedPlaces(user.sub);
  }

  @Post('saved-places')
  addSavedPlace(@CurrentUser() user: JwtPayload, @Body() body: { label: string; address: string; lat: number; lng: number }) {
    return this.usersService.addSavedPlace(user.sub, body);
  }

  @Delete('saved-places/:id')
  deleteSavedPlace(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.usersService.deleteSavedPlace(user.sub, id);
  }

}