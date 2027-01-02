import { Module } from '@nestjs/common';
import { DeskCallsController } from './desk-calls.controller';
import { DeskCallsService } from './desk-calls.service';

@Module({ controllers: [DeskCallsController], providers: [DeskCallsService] })
export class DeskCallsModule {}
