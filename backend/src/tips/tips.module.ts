import { Module } from '@nestjs/common';
import { WalletModule } from '../wallet/wallet.module';
import { TipsController, AdminTipsController } from './tips.controller';
import { TipsService } from './tips.service';

@Module({
  imports: [WalletModule],
  controllers: [TipsController, AdminTipsController],
  providers: [TipsService],
  exports: [TipsService],
})
export class TipsModule {}
