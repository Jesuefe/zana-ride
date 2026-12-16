import { Module } from '@nestjs/common';
import { CancellationsService } from './cancellations.service';
import { AdminCancellationsController } from './cancellations.controller';

@Module({ controllers: [AdminCancellationsController], providers: [CancellationsService] })
export class CancellationsModule {}
