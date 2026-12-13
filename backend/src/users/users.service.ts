import { BadRequestException, Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService) {}

  async findById(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: { wallet: true, driver: true, merchant: true },
    });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async findPrelaunchProfile(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, publicId: true, phone: true, email: true, firstName: true, lastName: true, phoneVerified: true, marketingConsent: true, waitlistExempt: true },
    });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async updatePrelaunchProfile(id: string, data: { email?: string; marketingConsent?: boolean }) {
    const update: { email?: string; marketingConsent?: boolean; marketingConsentAt?: Date | null } = {};
    if (data.email !== undefined) {
      const email = String(data.email ?? '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new BadRequestException('Enter a valid email address.');
      const owner = await this.prisma.user.findUnique({ where: { email }, select: { id: true } });
      if (owner && owner.id !== id) throw new ConflictException('An account with this email already exists');
      update.email = email;
    }
    if (data.marketingConsent !== undefined) {
      if (data.marketingConsent === true && !update.email) {
        const current = await this.prisma.user.findUnique({ where: { id }, select: { email: true } });
        if (!current?.email) throw new BadRequestException('Add an email address before opting in to launch updates.');
      }
      update.marketingConsent = data.marketingConsent === true;
      update.marketingConsentAt = data.marketingConsent === true ? new Date() : null;
    }
    await this.prisma.user.update({ where: { id }, data: update });
    return this.findPrelaunchProfile(id);
  }

  async updateProfile(id: string, data: { firstName?: string; lastName?: string; email?: string }) {
    const update: { firstName?: string; lastName?: string; email?: string } = {};
    if (data.firstName !== undefined) update.firstName = String(data.firstName).trim().slice(0, 60);
    if (data.lastName !== undefined) update.lastName = String(data.lastName).trim().slice(0, 60);
    if (data.email !== undefined) {
      // Email is required on every account (receipts, codes and statements
      // go by email only), so it can be changed but never cleared.
      const email = String(data.email ?? '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new BadRequestException('Enter a valid email address.');
      const owner = await this.prisma.user.findUnique({ where: { email }, select: { id: true } });
      if (owner && owner.id !== id) throw new ConflictException('An account with this email already exists');
      update.email = email;
    }
    return this.prisma.user.update({ where: { id }, data: update });
  }

  async myTrips(id: string) {
    return this.prisma.trip.findMany({
      where: { customerId: id },
      orderBy: { requestedAt: 'desc' },
      include: { driver: { include: { user: true } } },
    });
  }

  async updateLanguage(userId: string, language: string) {
    return this.prisma.user.update({ where: { id: userId }, data: { language } });
  }

  async getSavedPlaces(userId: string) {
    return this.prisma.savedPlace.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } });
  }

  async addSavedPlace(userId: string, data: { label: string; address: string; lat: number; lng: number }) {
    const count = await this.prisma.savedPlace.count({ where: { userId } });
    if (count >= 5) throw new Error('Maximum 5 saved places allowed');
    return this.prisma.savedPlace.create({ data: { userId, ...data } });
  }

  async deleteSavedPlace(userId: string, placeId: string) {
    return this.prisma.savedPlace.deleteMany({ where: { id: placeId, userId } });
  }

  // Account deletion (App Store Guideline 5.1.1(v)). Trips, payments and wallet
  // history must be kept for financial/legal records, so personal data is
  // anonymised and the account is blocked from signing in, rather than the row
  // being removed.
  async deleteAccount(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { wallet: true } });
    if (!user) throw new NotFoundException('User not found');
    if (user.role !== 'CUSTOMER') throw new BadRequestException('Only customer accounts can be deleted here. Contact support.');
    const activeTrips = await this.prisma.trip.count({
      where: {
        customerId: userId,
        status: { in: ['REQUESTED', 'SEARCHING_DRIVER', 'DRIVER_ASSIGNED', 'DRIVER_EN_ROUTE', 'DRIVER_ARRIVED', 'RIDE_IN_PROGRESS'] },
      },
    });
    if (activeTrips > 0) throw new BadRequestException('Finish or cancel your active ride before deleting your account.');
    if ((user.wallet?.balance ?? 0) > 0) {
      throw new BadRequestException('Your wallet still has a balance. Contact support@zanaride.rw to withdraw it before deleting your account.');
    }
    await this.prisma.$transaction([
      this.prisma.savedPlace.deleteMany({ where: { userId } }),
      this.prisma.pushToken.deleteMany({ where: { userId } }),
      this.prisma.user.update({
        where: { id: userId },
        data: {
          phone: `deleted-${userId}`,
          email: null,
          password: null,
          firstName: 'Deleted',
          lastName: 'User',
          status: 'BANNED',
        },
      }),
    ]);
    return { deleted: true };
  }

}
