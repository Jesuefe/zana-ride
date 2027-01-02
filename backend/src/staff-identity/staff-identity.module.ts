import { Module } from '@nestjs/common';
import { StorageService } from '../deliveries/storage.service';
import { StaffIdentityController } from './staff-identity.controller';
import { StaffIdentityService } from './staff-identity.service';

@Module({ controllers: [StaffIdentityController], providers: [StaffIdentityService, StorageService] })
export class StaffIdentityModule {}
