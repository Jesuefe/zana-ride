import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { AirportService } from './airport.service';

@Injectable()
export class AirportJobs {
  private readonly log = new Logger('AirportJobs');
  constructor(private airport: AirportService) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async sweep() {
    try {
      const r = await this.airport.sweep();
      if (r.offers || r.unpaid || r.reminders) this.log.log(`Passed on ${r.offers} unanswered ride(s), released ${r.unpaid} unpaid, sent ${r.reminders} reminder(s)`);
    } catch (e: any) {
      this.log.error(`Airport sweep failed: ${e?.message}`);
    }
  }
}
