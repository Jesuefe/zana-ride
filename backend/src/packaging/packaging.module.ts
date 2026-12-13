import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { PackagingService } from './packaging.service';
import { AdminPackagingController, MerchantPackagingController, PackagingPublicController } from './packaging.controller';

@Module({
  imports: [PrismaModule],
  controllers: [PackagingPublicController, MerchantPackagingController, AdminPackagingController],
  providers: [PackagingService],
})
export class PackagingModule {}
