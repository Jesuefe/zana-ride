import { Module } from '@nestjs/common';
import { GatewayModule } from '../gateway/gateway.module';
import { SafetyController } from './safety.controller';
import { SafetyService } from './safety.service';

@Module({ imports: [GatewayModule], controllers: [SafetyController], providers: [SafetyService], exports: [SafetyService] })
export class SafetyModule {}
