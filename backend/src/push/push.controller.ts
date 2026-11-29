import { Body, Controller, Delete, Get, Headers, Post, UseGuards } from '@nestjs/common';
import { WebPushService } from './web-push.service';
import { JwtAuthGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { PushService } from './push.service';

@Controller('push')
@UseGuards(JwtAuthGuard)
export class PushController {
  constructor(private push: PushService, private webPush: WebPushService) {}

  @Get('web/public-key')
  webPublicKey() {
    return { publicKey: this.webPush.publicKey };
  }

  @Post('web/subscribe')
  webSubscribe(@CurrentUser() user: JwtPayload, @Body() body: any, @Headers('user-agent') ua?: string) {
    return this.webPush.subscribe(user.sub, body?.subscription ?? body, ua);
  }

  @Delete('web/subscribe')
  webUnsubscribe(@CurrentUser() user: JwtPayload, @Body() body: { endpoint: string }) {
    return this.webPush.unsubscribe(user.sub, body?.endpoint);
  }

  /** The app calls this after the user grants notification permission. */
  @Post('register')
  register(
    @CurrentUser() user: JwtPayload,
    @Body() body: { token: string; platform?: string },
  ) {
    return this.push.registerToken(user.sub, body.token, body.platform);
  }

  /** Called on sign-out so the next person on that phone isn't reached. */
  @Delete('register')
  unregister(@Body() body: { token: string }) {
    return this.push.removeToken(body.token);
  }
}
