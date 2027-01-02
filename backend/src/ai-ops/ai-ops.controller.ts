import { BadRequestException, Body, Controller, Get, Post, Put, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, RolesGuard, Roles } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { AuditService } from '../audit/audit.service';
import { ClaudeClient } from './claude.client';
import { DailyDigestService } from './daily-digest.service';

// Admin only. The Claude key is typed here by the admin, stored encrypted, and never returned.
@Controller('admin/ai-ops')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AiOpsController {
  constructor(private readonly claude: ClaudeClient, private readonly digest: DailyDigestService, private readonly audit: AuditService) {}

  @Get('status') status() { return this.claude.publicStatus(); }

  @Put('settings')
  async settings(@CurrentUser() u: JwtPayload, @Body() b: { apiKey?: string; model?: string; enabled?: boolean; support?: boolean; digest?: boolean; watch?: boolean; digestEmail?: string }) {
    if (b.apiKey !== undefined && (typeof b.apiKey !== 'string' || (b.apiKey.trim() && !/^sk-ant-[A-Za-z0-9_\-]{20,}$/.test(b.apiKey.trim())))) throw new BadRequestException('That does not look like an Anthropic API key (it starts with sk-ant-)');
    if (b.digestEmail !== undefined && b.digestEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.digestEmail)) throw new BadRequestException('Enter a valid email address');
    await this.claude.saveSettings(u.sub, { apiKey: b.apiKey, model: b.model, enabled: b.enabled });
    await this.claude.saveFeatures(u.sub, { support: b.support, digest: b.digest, watch: b.watch, digestEmail: b.digestEmail });
    await this.audit.record({ actorId: u.sub, actorType: 'ADMIN', action: 'AI_OPS_SETTINGS_UPDATED', module: 'ai-ops', entityType: 'AiOps', result: 'SUCCESS', severity: 'HIGH', metadata: { keyChanged: Boolean(b.apiKey?.trim()), model: b.model, enabled: b.enabled, support: b.support, digest: b.digest, watch: b.watch, digestEmailChanged: b.digestEmail !== undefined } });
    return this.claude.publicStatus();
  }

  @Post('test')
  async test() {
    try { const r = await this.claude.complete({ system: 'Reply with the single word OK.', messages: [{ role: 'user', content: 'ping' }], maxTokens: 10 }); return { ok: true, reply: r.text.slice(0, 40) }; }
    catch (e: any) { return { ok: false, error: String(e?.message ?? 'failed').slice(0, 80) }; }
  }

  @Post('digest/send-now')
  sendNow(@CurrentUser() u: JwtPayload) { return this.digest.run(true, u.sub); }
}
