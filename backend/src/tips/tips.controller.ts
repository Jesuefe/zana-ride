import { Body, Controller, Delete, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, RolesGuard, Roles } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { TipsService } from './tips.service';

@Controller('tips')
@UseGuards(JwtAuthGuard)
export class TipsController {
  constructor(private tips: TipsService) {}

  /** Customer app: can this job be tipped, and has it been? */
  @Get('job')
  job(@CurrentUser() user: JwtPayload, @Query('tripId') tripId?: string, @Query('deliveryId') deliveryId?: string) {
    return this.tips.jobStatus(user.sub, tripId, deliveryId);
  }

  @Post()
  create(@CurrentUser() user: JwtPayload, @Body() body: { tripId?: string; deliveryId?: string; amount: number; method?: string; anonymous?: boolean; phone?: string; otp?: { pinId?: string; pin?: string } }) {
    return this.tips.create(user.sub, body);
  }

  /** Customer changes their mind about a tip chosen during the ride. */
  @Delete('plan')
  cancelPlan(@CurrentUser() user: JwtPayload, @Query('tripId') tripId?: string, @Query('deliveryId') deliveryId?: string) {
    return this.tips.cancelPlan(user.sub, tripId, deliveryId);
  }

  @Get(':id/status')
  status(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.tips.check(user.sub, id);
  }

  /** Driver app: tips received. */
  @Get('mine')
  mine(@CurrentUser() user: JwtPayload) {
    return this.tips.driverSummary(user.sub);
  }
}

@Controller('admin/tips')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AdminTipsController {
  constructor(private tips: TipsService) {}

  @Get()
  list(@Query('days') days?: string, @Query('flagged') flagged?: string) {
    return this.tips.adminList({ days: Number(days) || 30, flaggedOnly: flagged === '1' || flagged === 'true' });
  }
}
