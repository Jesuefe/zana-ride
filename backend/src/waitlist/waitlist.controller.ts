import { Controller, Get, GoneException, Post } from '@nestjs/common';
import { WaitlistService } from './waitlist.service';

@Controller('waitlist')
export class WaitlistController {
  constructor(private readonly waitlist: WaitlistService) {}

  @Get('count')
  count() { return this.waitlist.count(); }

  // The legacy phone-only waitlist has been retired. All new waitlist
  // registrations must create a normal, verified Zana customer account.
  @Post()
  join() {
    throw new GoneException('Waitlist registration now uses your normal Zana customer account. Visit https://app.zanaride.rw/signup.');
  }
}
