import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

// Rider: this many cancellations after a driver was assigned, within 24 hours,
// stop new ride requests until the oldest one is more than 24 hours old.
export const RIDER_LIMIT = Number(process.env.ZANA_RIDER_CANCEL_LIMIT ?? 3);
// Driver: this many cancellations after accepting, within 24 hours, put the
// driver offline on hold for DRIVER_HOLD_HOURS.
const DRIVER_LIMIT = Number(process.env.ZANA_DRIVER_CANCEL_LIMIT ?? 4);
const DRIVER_HOLD_HOURS = Number(process.env.ZANA_DRIVER_CANCEL_HOLD_HOURS ?? 2);
const DAY = 24 * 60 * 60 * 1000;

export type CancelStage = 'BEFORE_ASSIGN' | 'BEFORE_PICKUP' | 'AFTER_ARRIVED' | 'IN_PROGRESS';

export function stageOf(status: string): CancelStage {
  if (status === 'RIDE_IN_PROGRESS') return 'IN_PROGRESS';
  if (status === 'DRIVER_ARRIVED') return 'AFTER_ARRIVED';
  if (status === 'DRIVER_ASSIGNED' || status === 'DRIVER_EN_ROUTE') return 'BEFORE_PICKUP';
  return 'BEFORE_ASSIGN';
}

@Injectable()
export class CancellationService {
  private readonly logger = new Logger(CancellationService.name);
  constructor(private prisma: PrismaService) {}

  /** Writes the cancellation log row. Never throws: logging must not block a cancel. */
  async record(trip: { id: string; status: string; customerId: string; driverId: string | null }, by: 'CUSTOMER' | 'DRIVER', userId: string, reason?: string) {
    try {
      await this.prisma.tripCancellation.upsert({
        where: { tripId: trip.id },
        update: {},
        create: {
          tripId: trip.id,
          cancelledBy: by,
          userId,
          customerId: trip.customerId,
          driverId: trip.driverId,
          stage: stageOf(trip.status),
          reason: reason?.trim().slice(0, 300) || null,
        },
      });
    } catch (e: any) {
      this.logger.warn(`Could not log cancellation for ${trip.id}: ${e?.message}`);
    }
  }

  /** Blocks a new ride request from a rider who keeps cancelling after a driver is on the way. */
  async assertCustomerCanRequest(customerId: string) {
    const rows = await this.prisma.tripCancellation.findMany({
      where: { customerId, cancelledBy: 'CUSTOMER', stage: { not: 'BEFORE_ASSIGN' }, forgivenAt: null, createdAt: { gte: new Date(Date.now() - DAY) } },
      orderBy: { createdAt: 'asc' },
      select: { createdAt: true },
    });
    if (rows.length >= RIDER_LIMIT) {
      const until = new Date(rows[rows.length - RIDER_LIMIT].createdAt.getTime() + DAY);
      throw new ForbiddenException(
        `You cancelled ${rows.length} rides after a driver was on the way in the last 24 hours. You can request a ride again after ${until.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kigali' })}. If this is a mistake, contact support in live chat.`,
      );
    }
  }

  /** After a driver cancels: refresh the driver's cancellation rate and hold repeat cancellers offline. */
  async afterDriverCancel(driverId: string) {
    try {
      const since = new Date(Date.now() - 30 * DAY);
      const [cancelled, assigned, today] = await Promise.all([
        this.prisma.tripCancellation.count({ where: { driverId, cancelledBy: 'DRIVER', stage: { not: 'BEFORE_ASSIGN' }, createdAt: { gte: since } } }),
        this.prisma.trip.count({ where: { driverId, acceptedAt: { gte: since } } }),
        this.prisma.tripCancellation.count({ where: { driverId, cancelledBy: 'DRIVER', stage: { not: 'BEFORE_ASSIGN' }, createdAt: { gte: new Date(Date.now() - DAY) } } }),
      ]);
      const rate = assigned > 0 ? Math.min(100, Math.round((cancelled / assigned) * 1000) / 10) : 0;
      const data: Record<string, unknown> = { cancellationRate: rate };
      if (today >= DRIVER_LIMIT) {
        data.holdUntil = new Date(Date.now() + DRIVER_HOLD_HOURS * 60 * 60 * 1000);
        data.holdReason = `Cancelled ${today} rides in 24 hours`;
        data.onlineStatus = 'OFFLINE';
        data.activeSessionId = null;
      }
      await this.prisma.driver.update({ where: { id: driverId }, data });
    } catch (e: any) {
      this.logger.warn(`Driver cancel follow-up failed for ${driverId}: ${e?.message}`);
    }
  }
}
