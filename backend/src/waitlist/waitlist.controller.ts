import { Body, Controller, Get, Post } from '@nestjs/common';
import { IsBoolean, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { WaitlistService } from './waitlist.service';

class JoinWaitlistDto {
  @IsString() @MinLength(2) @MaxLength(100)
  fullName!: string;

  @IsString() @Matches(/^\+[1-9]\d{7,14}$/)
  phone!: string;

  @IsOptional() @IsString() @MaxLength(80)
  city?: string;

  @IsOptional() @IsIn(['WHATSAPP', 'SMS'])
  preferredNotificationChannel?: 'WHATSAPP' | 'SMS';

  @IsOptional() @IsString() @MaxLength(20)
  referralCode?: string;

  @IsBoolean()
  marketingConsent!: boolean;
}

@Controller('waitlist')
export class WaitlistController {
  constructor(private readonly waitlist: WaitlistService) {}

  @Get('count')
  count() { return this.waitlist.count(); }

  @Post()
  join(@Body() dto: JoinWaitlistDto) { return this.waitlist.join(dto); }
}
