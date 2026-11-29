import { Global, Module } from '@nestjs/common';
import { PushService } from './push.service';
import { WebPushService } from './web-push.service';
import { PushController } from './push.controller';
import { PrismaModule } from '../prisma/prisma.module';

@Global()
@Module({
  imports: [PrismaModule],
  controllers: [PushController],
  providers: [PushService, WebPushService],
  exports: [PushService, WebPushService],
})
export class PushModule {}
