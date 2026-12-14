import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { StorageService } from '../deliveries/storage.service';
import { PackagingService } from './packaging.service';
import { AdminPackagingController, MerchantPackagingController, PackagingPublicController } from './packaging.controller';

@Module({
  imports: [PrismaModule],
  controllers: [PackagingPublicController, MerchantPackagingController, AdminPackagingController],
  providers: [PackagingService, StorageService],
})
export class PackagingModule {}
