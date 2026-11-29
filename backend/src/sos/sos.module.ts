import { Module } from '@nestjs/common';
import { GatewayModule } from '../gateway/gateway.module';
import { EmailModule } from '../email/email.module';
import { SosController } from './sos.controller';

@Module({
  imports: [GatewayModule, EmailModule], controllers: [SosController] })
export class SosModule {}
