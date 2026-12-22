import { Module } from '@nestjs/common';
import { EmailModule } from '../email/email.module';
import { PushModule } from '../push/push.module';
import { SecurityModule } from '../security/security.module';
import { ShieldController } from './shield.controller';
import { ShieldService } from './shield.service';

@Module({ imports: [SecurityModule, PushModule, EmailModule], controllers: [ShieldController], providers: [ShieldService] })
export class ShieldModule {}
