import { Module } from '@nestjs/common';
import { DeliveriesModule } from '../deliveries/deliveries.module';
import { FoodPartnersController, FoodPartnerPortalController, AdminFoodPartnersController } from './food-partners.controller';
import { PartnerWebhookService } from './partner-webhook.service';
import { FoodPartnerApiKeyGuard, FoodPartnerSessionGuard, FoodPartnersService } from './food-partners.service';

@Module({
  imports: [DeliveriesModule],
  controllers: [FoodPartnersController, FoodPartnerPortalController, AdminFoodPartnersController],
  providers: [FoodPartnersService, PartnerWebhookService, FoodPartnerApiKeyGuard, FoodPartnerSessionGuard],
})
export class FoodPartnerModule {}
