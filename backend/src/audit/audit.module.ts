import { Global, Module } from '@nestjs/common';
import { EmailModule } from '../email/email.module';
import { AuditService } from './audit.service';
import { AuditFailureRecorder } from './audit-failure.recorder';
import { AuditCheckpointService } from './audit-checkpoint.service';

@Global()
@Module({
  imports: [EmailModule],
  providers: [AuditService, AuditFailureRecorder, AuditCheckpointService],
  exports: [AuditService, AuditFailureRecorder],
})
export class AuditModule {}
