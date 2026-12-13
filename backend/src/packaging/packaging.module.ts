import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import {
  AdminBusinessTypeController,
  AdminPackagingController,
  AdminPackagingStockController,
  MerchantPackagingController,
  MerchantPackagingStockController,
} from './packaging.controller';
import { PackagingService } from './packaging.service';
import { PackagingStockService } from './packaging-stock.service';

@Module({
  imports: [PrismaModule],
  controllers: [
    MerchantPackagingController,
    MerchantPackagingStockController,
    AdminPackagingController,
    AdminPackagingStockController,
    AdminBusinessTypeController,
  ],
  providers: [PackagingService, PackagingStockService],
  exports: [PackagingService, PackagingStockService],
})
export class PackagingModule {}
