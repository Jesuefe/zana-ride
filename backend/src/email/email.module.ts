import { Module } from '@nestjs/common';
import { EmailService } from './email.service';
import { ReceiptsService } from './receipts.service';

@Module({
  providers: [EmailService, ReceiptsService],
  exports: [EmailService, ReceiptsService],
})
export class EmailModule {}
