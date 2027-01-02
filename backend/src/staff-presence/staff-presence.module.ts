import { Module } from '@nestjs/common';
import { StaffPresenceController } from './staff-presence.controller';
import { StaffPresenceService } from './staff-presence.service';

@Module({ controllers: [StaffPresenceController], providers: [StaffPresenceService], exports: [StaffPresenceService] })
export class StaffPresenceModule {}
