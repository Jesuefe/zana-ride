import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { EmailModule } from '../email/email.module';
import { DiscoveryService } from './discovery.service';
import { AdminDiscoveryController, DiscoveryController } from './discovery.controller';

@Module({
  imports: [PrismaModule, EmailModule],
  controllers: [DiscoveryController, AdminDiscoveryController],
  providers: [DiscoveryService],
})
export class DiscoveryModule {}
