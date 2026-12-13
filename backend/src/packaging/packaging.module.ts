import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import {
  AdminBusinessTypeController,
  AdminPackagingController,
  MerchantPackagingController,
} from './packaging.controller';
import { PackagingService } from './packaging.service';

@Module({
  imports: [PrismaModule],
  controllers: [MerchantPackagingController, AdminPackagingController, AdminBusinessTypeController],
  providers: [PackagingService],
  exports: [PackagingService],
})
export class PackagingModule {}
