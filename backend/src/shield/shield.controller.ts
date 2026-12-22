import { BadRequestException, Body, Controller, Get, Headers, Param, Post, Put, Query, Req, Res } from '@nestjs/common';
import { clientIp } from '../security/security.rules';
import { SecurityBus } from '../security/security.service';
import { ShieldService, LiveEvent } from './shield.service';

const bearer = (h?: string) => (h && h.startsWith('Bearer ') ? h.slice(7).trim() : '');

/**
 * Zana Shield API.
 *  - The app is view-only: it pairs once with a code, then only reads (status, events, live stream).
 *  - Server agents and the watchdog write through /shield/ingest/* with the shared SHIELD_INGEST_TOKEN.
 */
@Controller('shield')
export class ShieldController {
  constructor(private s: ShieldService) {}

  @Post('pair')
  async pair(@Req() req: any, @Body() b: { code?: string; fcmToken?: string }) {
    try { return await this.s.pair(String(b?.code || ''), b?.fcmToken); }
    catch (e) { void SecurityBus.instance?.authFail(clientIp(req), '/shield/pair', 'bad pairing code'); throw e; }
  }

  @Get('status') async status(@Headers('authorization') a?: string) { await this.s.authenticate(bearer(a)); return this.s.status(); }

  @Get('events') async events(@Headers('authorization') a: string | undefined, @Query() q: any) { await this.s.authenticate(bearer(a)); return this.s.events(q); }

  @Put('device/fcm')
  async fcm(@Headers('authorization') a: string | undefined, @Body() b: { fcmToken?: string }) {
    const d = await this.s.authenticate(bearer(a));
    if (!b?.fcmToken) throw new BadRequestException('fcmToken required');
    await this.s.setFcmToken(d.id, b.fcmToken);
    return { ok: true };
  }

  /** Server-sent events: every security event, the moment it happens. */
  @Get('stream')
  async stream(@Headers('authorization') a: string | undefined, @Req() req: any, @Res() res: any) {
    await this.s.authenticate(bearer(a));
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders?.();
    res.write(': connected\n\n');
    const on = (e: LiveEvent) => res.write(`data: ${JSON.stringify(e)}\n\n`);
    this.s.bus.on('event', on);
    const beat = setInterval(() => res.write(': beat\n\n'), 15_000);
    req.on('close', () => { clearInterval(beat); this.s.bus.off('event', on); });
  }

  // ── writers (shared token) ────────────────────────────────────────────
  @Post('ingest/event') async ingestEvent(@Headers('x-shield-token') t: string | undefined, @Body() b: any) { this.s.assertIngestToken(t); return this.s.ingestEvent(b || {}); }
  @Post('ingest/heartbeat') async heartbeat(@Headers('x-shield-token') t: string | undefined, @Body() b: any) { this.s.assertIngestToken(t); return this.s.heartbeat(b || {}); }
  @Post('ingest/pairings') async pairing(@Headers('x-shield-token') t: string | undefined, @Body() b: { label?: string; hours?: number }) { this.s.assertIngestToken(t); return this.s.createPairing(b?.label || 'Device', Math.min(Number(b?.hours) || 24, 72)); }
  @Get('ingest/devices') async devices(@Headers('x-shield-token') t: string | undefined) { this.s.assertIngestToken(t); return this.s.listDevices(); }
  @Post('ingest/devices/:id/revoke') async revoke(@Headers('x-shield-token') t: string | undefined, @Param('id') id: string) { this.s.assertIngestToken(t); return this.s.revoke(id); }
}
