import { Module } from '@nestjs/common';
import { GatewayModule } from '../gateway/gateway.module';
import { TeamRequestsController } from './team-requests.controller';
import { TeamRequestsService } from './team-requests.service';

@Module({ imports: [GatewayModule], controllers: [TeamRequestsController], providers: [TeamRequestsService], exports: [TeamRequestsService] })
export class TeamRequestsModule {}
