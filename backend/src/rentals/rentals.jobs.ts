import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { RentalsService } from './rentals.service';

@Injectable()
export class RentalsJobs {
  private readonly log = new Logger('RentalsJobs');
  constructor(private rentals: RentalsService) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async expire() {
    try {
      const r = await this.rentals.expireStale();
      if (r.requests || r.unpaid) this.log.log(`Expired ${r.requests} unanswered request(s) and ${r.unpaid} unpaid acceptance(s)`);
      await this.rentals.sweep();
    } catch (e: any) {
      this.log.error(`Expiry sweep failed: ${e?.message}`);
    }
  }
}
