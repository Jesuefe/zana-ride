import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { SecurityController } from './security.controller';
import { SecurityInterceptor } from './security.interceptor';
import { SecurityService } from './security.service';

@Module({
  controllers: [SecurityController],
  providers: [SecurityService, { provide: APP_INTERCEPTOR, useClass: SecurityInterceptor }],
  exports: [SecurityService],
})
export class SecurityModule {}
