import { Module } from '@nestjs/common';
import { AccountDeletionService } from './account-deletion.service';
import { AdminDeletionController, CustomerDeletionController } from './account-deletion.controller';

@Module({ controllers: [CustomerDeletionController, AdminDeletionController], providers: [AccountDeletionService], exports: [AccountDeletionService] })
export class AccountDeletionModule {}
