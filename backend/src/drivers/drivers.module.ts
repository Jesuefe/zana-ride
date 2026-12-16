import { Module } from '@nestjs/common';
import { StorageService } from '../deliveries/storage.service';
import { GatewayModule } from '../gateway/gateway.module';
import { DriversController, AdminDriversController, PublicDriversController } from './drivers.controller';
import { DriversService } from './drivers.service';
import { DocumentExpiryService } from './document-expiry.service';
import { DriverStatementsService } from './driver-statements.service';
import { EmailModule } from '../email/email.module';
import { NavigationModule } from '../navigation/navigation.module';

@Module({
  imports: [GatewayModule, EmailModule, NavigationModule],
  controllers: [DriversController, AdminDriversController, PublicDriversController],
  providers: [DriversService, StorageService, DocumentExpiryService, DriverStatementsService],
  exports: [DriversService, DocumentExpiryService, DriverStatementsService],
})
export class DriversModule {}
