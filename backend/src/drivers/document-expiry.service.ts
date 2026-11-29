import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DriverOnlineStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { EmailService } from '../email/email.service';
import { noticeEmail } from '../email/notice-template';
import { DriversService } from './drivers.service';

// Daily (08:00 Kigali) document check:
//  • 30 / 7 / 1 days before a required paper expires → reminder email
//  • on expiry → driver taken offline and emailed; go-online stays blocked
//    (DriversService.assertCanGoOnline) until a new copy is verified.
// Every email is sent at most once per document per stage (Redis key).

const STAGES = [30, 7, 1] as const;
const DAY = 86_400_000;
const fmt = (d: Date) => d.toLocaleDateString('en-GB', { timeZone: 'Africa/Kigali', day: 'numeric', month: 'long', year: 'numeric' });
const DRIVER_URL = (process.env.DRIVER_APP_URL || 'https://driver.zanaride.rw').replace(/\/$/, '');

@Injectable()
export class DocumentExpiryService {
  private readonly logger = new Logger(DocumentExpiryService.name);
  constructor(private prisma: PrismaService, private redis: RedisService, private email: EmailService) {}

  static get requiredLabels() {
    return [...DriversService.REQUIRED_DOCUMENTS, ...DriversService.REQUIRED_VEHICLE_DOCUMENTS];
  }

  private async once(key: string) {
    try { return await this.redis.setIfAbsent(`docexp:${key}`, '1', 60 * 60 * 24 * 120); } catch { return false; }
  }

  @Cron('0 6 * * *') // 06:00 UTC = 08:00 Kigali
  async run() {
    const now = Date.now();
    const docs = await this.prisma.driverDocument.findMany({
      where: { supersededAt: null, expiresAt: { not: null, lt: new Date(now + 31 * DAY) }, label: { in: DocumentExpiryService.requiredLabels } },
      select: {
        id: true, label: true, expiresAt: true, vehicleId: true,
        vehicle: { select: { plate: true, status: true } },
        driver: { select: { id: true, onlineStatus: true, user: { select: { firstName: true, email: true } } } },
      },
    });
    let reminders = 0, lapsed = 0;
    for (const d of docs) {
      // A paper on a vehicle that isn't in use doesn't stop the driver working.
      if (d.vehicleId && d.vehicle?.status !== 'APPROVED') continue;
      const exp = d.expiresAt!;
      const daysLeft = Math.ceil((exp.getTime() - now) / DAY);
      const to = d.driver.user?.email;
      const name = d.driver.user?.firstName || 'there';
      const what = d.vehicle?.plate ? `${d.label} (${d.vehicle.plate})` : d.label;
      if (exp.getTime() <= now) {
        if (d.driver.onlineStatus === DriverOnlineStatus.ONLINE) {
          await this.prisma.driver.update({ where: { id: d.driver.id }, data: { onlineStatus: DriverOnlineStatus.OFFLINE, activeSessionId: null } });
        }
        if (to && (await this.once(`${d.id}:expired`))) {
          lapsed++;
          await this.email.send(to, `Your ${d.label} has expired — upload a new one to keep driving`, noticeEmail({
            preheader: `Your ${what} expired on ${fmt(exp)}. You can't go online until a new copy is approved.`,
            kicker: 'Document expired', tone: 'danger',
            title: `Your ${d.label} has expired`,
            paragraphs: [`Hi ${name}, your ${what} expired on ${fmt(exp)}.`, "You can't go online on Zana until you upload a valid copy and our team approves it. Most uploads are checked the same day."],
            button: { label: 'Upload a new copy', url: `${DRIVER_URL}/documents` },
            note: 'Driving with expired papers can also mean a fine and no insurance cover if something happens.',
          }));
        }
        continue;
      }
      const stage = STAGES.filter((s) => daysLeft <= s).pop();
      if (!stage || !to) continue;
      if (!(await this.once(`${d.id}:${stage}:${exp.toISOString().slice(0, 10)}`))) continue;
      reminders++;
      await this.email.send(to, daysLeft <= 1 ? `Your ${d.label} expires tomorrow` : `Your ${d.label} expires in ${daysLeft} days`, noticeEmail({
        preheader: `Upload a renewed ${d.label} before ${fmt(exp)} to keep driving without interruption.`,
        kicker: 'Document reminder', tone: daysLeft <= 7 ? 'warning' : 'normal',
        title: daysLeft <= 1 ? `Your ${d.label} expires tomorrow` : `Your ${d.label} expires in ${daysLeft} days`,
        paragraphs: [`Hi ${name}, your ${what} expires on ${fmt(exp)}.`, 'Upload the renewed document now so we can approve it before then. When a required document expires, your account goes offline automatically until a new one is approved.'],
        button: { label: 'Upload renewed document', url: `${DRIVER_URL}/documents` },
      }));
    }
    if (reminders || lapsed) this.logger.log(`Document expiry: ${reminders} reminders, ${lapsed} expiry notices`);
    return { reminders, lapsed };
  }
}
