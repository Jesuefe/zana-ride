import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class WaitlistService {
  constructor(private readonly prisma: PrismaService) {}

  async count() {
    const count = await this.prisma.user.count({
      where: { role: 'CUSTOMER', status: 'ACTIVE', phoneVerified: true, marketingConsent: true, waitlistExempt: false },
    });
    return { count };
  }

  private async findUser(identifier: string) {
    const id = String(identifier ?? '').trim();
    if (!id) throw new BadRequestException('IDENTIFIER_REQUIRED');
    const user = await this.prisma.user.findFirst({
      where: { OR: [{ id }, { publicId: id }, { phone: id }, { email: id.toLowerCase() }] },
      select: { id: true, phone: true, email: true, firstName: true, lastName: true, role: true, waitlistExempt: true },
    });
    if (!user) throw new NotFoundException('USER_NOT_FOUND');
    return user;
  }

  // Exempt accounts skip the pre-launch waitlist screen and use the app normally.
  async setExempt(adminId: string, identifier: string, exempt: boolean, note?: string) {
    const user = await this.findUser(identifier);
    if (user.role !== 'CUSTOMER') throw new BadRequestException('ONLY_CUSTOMER_ACCOUNTS');
    const updated = await this.prisma.user.update({
      where: { id: user.id },
      data: { waitlistExempt: exempt, waitlistExemptNote: exempt ? (note?.trim().slice(0, 200) || null) : null },
      select: { id: true, phone: true, firstName: true, lastName: true, waitlistExempt: true, waitlistExemptNote: true },
    });
    try {
      await this.prisma.auditLog.create({
        data: { actorId: adminId, action: exempt ? 'WAITLIST_EXEMPT_GRANTED' : 'WAITLIST_EXEMPT_REVOKED', entityType: 'User', entityId: user.id, metadataJson: JSON.stringify({ note: note ?? null }) },
      });
    } catch { /* audit is best-effort */ }
    return updated;
  }

  listExempt() {
    return this.prisma.user.findMany({
      where: { waitlistExempt: true },
      select: { id: true, phone: true, firstName: true, lastName: true, waitlistExemptNote: true },
      orderBy: { createdAt: 'asc' },
    });
  }
}
