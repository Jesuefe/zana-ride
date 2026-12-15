import { Module } from '@nestjs/common';
import { GatewayModule } from '../gateway/gateway.module';
import { EmailModule } from '../email/email.module';
import { SosController } from './sos.controller';
import { TripsModule } from '../trips/trips.module';
import { SafetyModule } from '../safety/safety.module';

@Module({
  imports: [GatewayModule, EmailModule, TripsModule, SafetyModule], controllers: [SosController] })
export class SosModule {}
