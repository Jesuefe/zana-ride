import { Module } from '@nestjs/common';
import { GatewayModule } from '../gateway/gateway.module';
import { DeliveriesModule } from '../deliveries/deliveries.module';
import { MerchantModule } from '../merchant/merchant.module';
import { OpsFixesController } from './ops-fixes.controller';
import { OpsFixesService } from './ops-fixes.service';

@Module({ imports: [GatewayModule, DeliveriesModule, MerchantModule], controllers: [OpsFixesController], providers: [OpsFixesService], exports: [OpsFixesService] })
export class OpsFixesModule {}
