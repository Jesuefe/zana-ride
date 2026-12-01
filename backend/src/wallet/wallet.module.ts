import { Module } from '@nestjs/common';
import { GatewayModule } from '../gateway/gateway.module';
import { WalletController } from './wallet.controller';
import { WalletService } from './wallet.service';
import { EversendService } from './eversend.service';
import { EversendPaymentAdapter } from './eversend-payment.adapter';
import { ReconcileService } from './reconcile.service';
import { EmailModule } from '../email/email.module';

@Module({
  imports: [GatewayModule, EmailModule],
  controllers: [WalletController],
  providers: [WalletService, EversendPaymentAdapter, EversendService, ReconcileService],
  exports: [WalletService, EversendService],
})
export class WalletModule {}
