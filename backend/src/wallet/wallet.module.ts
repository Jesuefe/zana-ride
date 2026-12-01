import { Module } from '@nestjs/common';
import { GatewayModule } from '../gateway/gateway.module';
import { WalletController } from './wallet.controller';
import { WalletService } from './wallet.service';
import { EversendService } from './eversend.service';
import { EversendPaymentAdapter } from './eversend-payment.adapter';
import { ReconcileService } from './reconcile.service';
import { EmailModule } from '../email/email.module';
import { FinanceModule } from '../finance/finance.module';
import { WithdrawalSecurityService } from './withdrawal-security.service';
import { AdminWithdrawalController } from './admin-withdrawal.controller';
import { TopUpRefundService } from './topup-refund.service';
import { AdminRefundController } from './admin-refund.controller';

@Module({
  imports: [GatewayModule, EmailModule, FinanceModule],
  controllers: [WalletController, AdminWithdrawalController, AdminRefundController],
  providers: [TopUpRefundService, WithdrawalSecurityService, WalletService, EversendPaymentAdapter, EversendService, ReconcileService],
  exports: [WalletService, EversendService, WithdrawalSecurityService],
})
export class WalletModule {}
