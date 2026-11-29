import { Module } from '@nestjs/common';
import { EmailModule } from '../email/email.module';
import { BusinessController, AdminBusinessController } from './business.controller';
import { BusinessService } from './business.service';

@Module({
  imports: [EmailModule],
  controllers: [BusinessController, AdminBusinessController],
  providers: [BusinessService],
  exports: [BusinessService],
})
export class BusinessModule {}
