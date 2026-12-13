import { Module } from '@nestjs/common';
import { AdminWaitlistController, WaitlistController } from './waitlist.controller';
import { WaitlistService } from './waitlist.service';

@Module({ controllers: [WaitlistController, AdminWaitlistController], providers: [WaitlistService] })
export class WaitlistModule {}
