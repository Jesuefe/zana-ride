import { EmailModule } from './email/email.module';
import { BusinessModule } from './business/business.module';
import { Module } from '@nestjs/common';
import { DiscoveryModule } from './discovery/discovery.module';
import { PackagingModule } from './packaging/packaging.module';
import { WaitlistModule } from './waitlist/waitlist.module';
import { ScheduleModule } from '@nestjs/schedule';
import { RedisModule } from './redis/redis.module';
import { CommonModule } from './common/common.module';
import { PushModule } from './push/push.module';
import { MarketsModule } from './markets/markets.module';
import { DriverMarketModule } from './driver-market/driver-market.module';
import { PurchaseFloatModule } from './markets/purchase-float.module';
import { GatewayModule } from './gateway/gateway.module';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { AuditModule } from './audit/audit.module';
import { DeskCallsModule } from './desk-calls/desk-calls.module';
import { StaffIdentityModule } from './staff-identity/staff-identity.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { DriversModule } from './drivers/drivers.module';
import { TripsModule } from './trips/trips.module';
import { WalletModule } from './wallet/wallet.module';
import { TipsModule } from './tips/tips.module';
import { MerchantModule } from './merchant/merchant.module';
import { DeliveriesModule } from './deliveries/deliveries.module';
import { VehicleCatalogueModule } from './vehicle-catalogue/vehicle-catalogue.module';
import { AdminModule } from './admin/admin.module';
import { ChatModule } from './chat/chat.module';
import { SosModule } from './sos/sos.module';
import { SafetyModule } from './safety/safety.module';
import { SupportCrmModule } from './support-crm/support-crm.module';
import { OpsFixesModule } from './ops-fixes/ops-fixes.module';
import { TeamRequestsModule } from './team-requests/team-requests.module';
import { StaffPresenceModule } from './staff-presence/staff-presence.module';
import { AiOpsModule } from './ai-ops/ai-ops.module';
import { StaffPerformanceModule } from './staff-performance/staff-performance.module';
import { RetentionModule } from './retention/retention.module';
import { ReferralsModule } from './referrals/referrals.module';
import { TripLiveModule } from './trip-live/trip-live.module';
import { SecurityModule } from './security/security.module';
import { ShieldModule } from './shield/shield.module';
import { SecurityThrottlerGuard } from './security/security.guard';
import { NavigationModule } from './navigation/navigation.module';
import { RoadReportsModule } from './road-reports/road-reports.module';
import { JobsModule } from './jobs/jobs.module';
import { MerchantPlacesModule } from './merchant-places/merchant-places.module';
import { PlacesModule } from './places/places.module';
import { CancellationsModule } from './cancellations/cancellations.module';
import { RentalsModule } from './rentals/rentals.module';
import { AirportModule } from './airport/airport.module';
import { AccountDeletionModule } from './account-deletion/account-deletion.module';
import { WebhooksModule } from './webhooks/webhooks.module';
import { CallsModule } from './calls/calls.module';
import { HealthController } from './health.controller';
import { ServiceAreasController } from './service-areas.controller';
import { FinanceModule } from './finance/finance.module';
import { ZanaAiModule } from './zana-ai/zana-ai.module';
import { DownloadsModule } from './downloads/downloads.module';
import { CustomerSupportController } from './support.controller';
import { SupportWhatsappController } from './support-whatsapp.controller';
import { CustomerSupportChatsController, AdminSupportChatsController, AdminCustomerSummaryController } from './support-chats.controller';
import { RiderRegistrationController } from './rider-registration.controller';
import { MerchantRegistrationController } from './merchant-registration.controller';
import { FoodPartnerModule } from './food-partners/food-partners.module';

@Module({
  imports: [
    EmailModule,
    ScheduleModule.forRoot(),
    WaitlistModule,
    RedisModule,
    CommonModule,
    PushModule,
    MarketsModule,
    DriverMarketModule,
    PurchaseFloatModule,
    GatewayModule,
    ThrottlerModule.forRoot([
      { name: 'short', ttl: 1000, limit: 30 },
      { name: 'long', ttl: 60000, limit: 600 },
    ]),
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    AuditModule,
    StaffIdentityModule,
    DeskCallsModule,
    AuthModule,
    UsersModule,
    DriversModule,
    TripsModule,
    WalletModule,
    TipsModule,
    MerchantModule,
    DiscoveryModule,
    PackagingModule,
    DeliveriesModule,
    VehicleCatalogueModule,
    FoodPartnerModule,
    AdminModule,
    ChatModule,
    SosModule,
    SafetyModule,
    SupportCrmModule,
    OpsFixesModule,
    TeamRequestsModule,
    StaffPerformanceModule,
    StaffPresenceModule,
    AiOpsModule,
    RetentionModule,
    ReferralsModule,
    TripLiveModule,
    SecurityModule,
    ShieldModule,
    AccountDeletionModule,
    CancellationsModule,
    RentalsModule,
    AirportModule,
    NavigationModule,
    RoadReportsModule,
    JobsModule,
    MerchantPlacesModule,
    PlacesModule,
    WebhooksModule,
    BusinessModule,
    CallsModule,
    FinanceModule,
    ZanaAiModule,
    DownloadsModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: SecurityThrottlerGuard }],
  controllers: [HealthController, ServiceAreasController, CustomerSupportController, SupportWhatsappController, CustomerSupportChatsController, AdminSupportChatsController, AdminCustomerSummaryController, RiderRegistrationController, MerchantRegistrationController],
})
export class AppModule {}
