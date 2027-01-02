import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';

export const DEFAULT_MODEL = 'claude-sonnet-5-5';
const KEY_ROW = 'ai_ops_claude';      // encrypted key + model + master switch
const FEATURE_ROW = 'ai_ops_features'; // { support: boolean, digest: boolean, digestEmail: string }

export type ClaudeTool = { name: string; description: string; input_schema: Record<string, unknown> };
export type ClaudeBlock = { type: 'text'; text: string } | { type: 'tool_use'; id: string; name: string; input: any } | { type: 'tool_result'; tool_use_id: string; content: string };
export type ClaudeMessage = { role: 'user' | 'assistant'; content: string | ClaudeBlock[] };
export type ClaudeReply = { text: string; toolUses: Array<{ id: string; name: string; input: any }>; stopReason: string; content: ClaudeBlock[] };

export type AiFeatures = { support: boolean; digest: boolean; watch: boolean; digestEmail: string };

/** Pure helpers so they can be tested without a database. */
export function encryptSecret(value: string, master: string) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', createHash('sha256').update(master).digest(), iv);
  const enc = Buffer.concat([c.update(value, 'utf8'), c.final()]);
  return `${iv.toString('hex')}:${c.getAuthTag().toString('hex')}:${enc.toString('hex')}`;
}
export function decryptSecret(value: string, master: string) {
  const [iv, tag, data] = value.split(':');
  if (!iv || !tag || !data) throw new Error('INVALID_SECRET');
  const d = createDecipheriv('aes-256-gcm', createHash('sha256').update(master).digest(), Buffer.from(iv, 'hex'));
  d.setAuthTag(Buffer.from(tag, 'hex'));
  return Buffer.concat([d.update(Buffer.from(data, 'hex')), d.final()]).toString('utf8');
}

@Injectable()
export class ClaudeClient {
  private readonly log = new Logger('ClaudeClient');
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  private master() { return this.config.get<string>('SETTINGS_ENCRYPTION_KEY') || this.config.get<string>('JWT_SECRET') || ''; }

  async getSettings(): Promise<{ enabled: boolean; model: string; apiKey: string }> {
    const row = await this.prisma.supportConfig.findUnique({ where: { key: KEY_ROW } });
    let stored: any = null; try { stored = row ? JSON.parse(row.value) : null; } catch { stored = null; }
    let apiKey = '';
    if (stored?.apiKeyEncrypted && this.master()) { try { apiKey = decryptSecret(stored.apiKeyEncrypted, this.master()); } catch { apiKey = ''; } }
    if (!apiKey) apiKey = this.config.get<string>('ANTHROPIC_API_KEY') || '';
    return { enabled: stored ? stored.enabled !== false : Boolean(apiKey), model: String(stored?.model || this.config.get<string>('ANTHROPIC_MODEL') || DEFAULT_MODEL), apiKey };
  }

  /** What the admin screen may see: never the key itself. */
  async publicStatus() {
    const s = await this.getSettings();
    return { hasKey: Boolean(s.apiKey), enabled: s.enabled, model: s.model, features: await this.getFeatures() };
  }

  async saveSettings(adminId: string, b: { apiKey?: string; model?: string; enabled?: boolean }) {
    if (!this.master()) throw new Error('SETTINGS_ENCRYPTION_KEY_NOT_CONFIGURED');
    const row = await this.prisma.supportConfig.findUnique({ where: { key: KEY_ROW } });
    let stored: any = {}; try { stored = row ? JSON.parse(row.value) : {}; } catch { stored = {}; }
    if (typeof b.apiKey === 'string' && b.apiKey.trim()) stored.apiKeyEncrypted = encryptSecret(b.apiKey.trim(), this.master());
    if (typeof b.model === 'string' && /^[a-z0-9.\-]{3,60}$/i.test(b.model.trim())) stored.model = b.model.trim();
    if (typeof b.enabled === 'boolean') stored.enabled = b.enabled;
    await this.prisma.supportConfig.upsert({ where: { key: KEY_ROW }, create: { key: KEY_ROW, value: JSON.stringify(stored), updatedBy: adminId }, update: { value: JSON.stringify(stored), updatedBy: adminId } });
  }

  async getFeatures(): Promise<AiFeatures> {
    const row = await this.prisma.supportConfig.findUnique({ where: { key: FEATURE_ROW } });
    let f: any = {}; try { f = row ? JSON.parse(row.value) : {}; } catch { f = {}; }
    return { support: f.support === true, digest: f.digest !== false, watch: f.watch !== false, digestEmail: typeof f.digestEmail === 'string' && f.digestEmail.includes('@') ? f.digestEmail : (this.config.get<string>('AI_DIGEST_EMAIL') || 'ajesuefe@gmail.com') };
  }
  async saveFeatures(adminId: string, b: Partial<AiFeatures>) {
    const cur = await this.getFeatures();
    const next = { support: typeof b.support === 'boolean' ? b.support : cur.support, digest: typeof b.digest === 'boolean' ? b.digest : cur.digest, watch: typeof b.watch === 'boolean' ? b.watch : cur.watch, digestEmail: typeof b.digestEmail === 'string' && b.digestEmail.includes('@') ? b.digestEmail.trim().slice(0, 200) : cur.digestEmail };
    await this.prisma.supportConfig.upsert({ where: { key: FEATURE_ROW }, create: { key: FEATURE_ROW, value: JSON.stringify(next), updatedBy: adminId }, update: { value: JSON.stringify(next), updatedBy: adminId } });
    return next;
  }

  /** One call to the Claude Messages API. Throws when Claude is not configured or the call fails. */
  async complete(opts: { system: string; messages: ClaudeMessage[]; tools?: ClaudeTool[]; maxTokens?: number }): Promise<ClaudeReply> {
    const s = await this.getSettings();
    if (!s.enabled || !s.apiKey) throw new Error('CLAUDE_NOT_CONFIGURED');
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': s.apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: s.model, max_tokens: opts.maxTokens ?? 1024, system: opts.system, messages: opts.messages, ...(opts.tools?.length ? { tools: opts.tools } : {}) }),
      signal: AbortSignal.timeout(45_000),
    });
    const raw = await res.text();
    if (!res.ok) { this.log.warn(`Claude HTTP ${res.status}: ${raw.slice(0, 200)}`); throw new Error(`CLAUDE_HTTP_${res.status}`); }
    const j = JSON.parse(raw);
    const content: ClaudeBlock[] = Array.isArray(j.content) ? j.content : [];
    return {
      text: content.filter((b): b is { type: 'text'; text: string } => b.type === 'text').map(b => b.text).join('\n').trim(),
      toolUses: content.filter((b): b is { type: 'tool_use'; id: string; name: string; input: any } => b.type === 'tool_use').map(b => ({ id: b.id, name: b.name, input: b.input })),
      stopReason: String(j.stop_reason ?? ''), content,
    };
  }
}
