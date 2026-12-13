import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';

type JoinInput = {
  fullName: string;
  phone: string;
  city?: string;
  preferredNotificationChannel?: 'WHATSAPP' | 'SMS';
  referralCode?: string;
  marketingConsent: boolean;
};

@Injectable()
export class WaitlistService {
  constructor(private readonly prisma: PrismaService) {}

  async count() {
    const count = await this.prisma.waitlistEntry.count();
    return { count };
  }

  async join(input: JoinInput) {
    const phone = input.phone.replace(/[\s()-]/g, '');
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) {
      throw new BadRequestException('Enter a valid international phone number, including country code.');
    }
    const existing = await this.prisma.waitlistEntry.findUnique({ where: { phone } });
    if (existing) {
      return { joined: true, alreadyJoined: true, referralCode: existing.referralCode, city: existing.city };
    }

    let referredByCode: string | null = null;
    if (input.referralCode) {
      const referral = await this.prisma.waitlistEntry.findUnique({
        where: { referralCode: input.referralCode.trim().toUpperCase() },
        select: { referralCode: true },
      });
      if (referral) referredByCode = referral.referralCode;
    }

    const referralCode = randomBytes(5).toString('hex').toUpperCase();
    try {
      const entry = await this.prisma.waitlistEntry.create({
        data: {
          fullName: input.fullName.trim(),
          phone,
          city: (input.city || 'Kigali').trim(),
          preferredNotificationChannel: input.preferredNotificationChannel || 'WHATSAPP',
          referralCode,
          referredByCode,
          marketingConsent: input.marketingConsent,
        },
        select: { referralCode: true, city: true },
      });
      return { joined: true, alreadyJoined: false, referralCode: entry.referralCode, city: entry.city };
    } catch (error: any) {
      if (error?.code === 'P2002') {
        const duplicate = await this.prisma.waitlistEntry.findUnique({ where: { phone } });
        if (duplicate) return { joined: true, alreadyJoined: true, referralCode: duplicate.referralCode, city: duplicate.city };
        throw new ConflictException('Please try again.');
      }
      throw error;
    }
  }
}
