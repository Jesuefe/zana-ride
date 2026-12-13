import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class WaitlistService {
  constructor(private readonly prisma: PrismaService) {}

  async count() {
    const count = await this.prisma.user.count({
      where: { role: 'CUSTOMER', status: 'ACTIVE', phoneVerified: true, marketingConsent: true },
    });
    return { count };
  }
}
