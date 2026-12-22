import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Patch, Post, Put, Query, Req, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { createWriteStream, existsSync, mkdirSync, renameSync, statSync, unlinkSync, createReadStream } from 'fs';
import { createHash, timingSafeEqual } from 'crypto';
import { resolve, join } from 'path';
import { JwtAuthGuard, RolesGuard, Roles } from '../auth/roles.guard';
import { PrismaService } from '../prisma/prisma.service';

const APPS = ['driver', 'merchant', 'customer', 'admin', 'shield'] as const;
// The security monitor is for the Zana team only: it can be published and updated, but is never listed in the public store.
const UNLISTED = new Set<string>(['shield']);
const APP_LABEL: Record<string, string> = {
  driver: 'Zana Driver', merchant: 'Zana Merchant', customer: 'Zana', admin: 'Zana Admin', shield: 'Zana Shield',
};
const MAX_APK_BYTES = 150 * 1024 * 1024;

function releasesDir() {
  const dir = resolve(process.env.ZANA_RELEASES_DIR || '/var/www/zana-downloads/releases');
  mkdirSync(dir, { recursive: true });
  return dir;
}

function assertApp(app: string) {
  if (!(APPS as readonly string[]).includes(app)) throw new NotFoundException('Unknown app');
}

@Controller('downloads')
export class DownloadsController {
  constructor(private prisma: PrismaService) {}

  // Old direct link, still used by the merchant page.
  @Get('merchant.apk')
  async downloadMerchantApk(@Res() res: Response) {
    const latest = await this.latest('merchant');
    if (latest) return this.sendRelease(latest, res);
    const filePath = resolve(process.env.ZANA_MERCHANT_APK_PATH || '/var/www/zana-downloads/zana-merchant.apk');
    if (!existsSync(filePath)) throw new NotFoundException('Merchant APK is not available yet');
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', 'attachment; filename="zana-merchant.apk"');
    return res.sendFile(filePath);
  }

  private latest(app: string) {
    return this.prisma.appRelease.findFirst({ where: { app, active: true }, orderBy: { versionCode: 'desc' } });
  }

  private view(r: any) {
    return {
      app: r.app,
      name: APP_LABEL[r.app] ?? r.app,
      versionName: r.versionName,
      versionCode: r.versionCode,
      sizeBytes: r.sizeBytes,
      sha256: r.sha256,
      notes: r.notes,
      mandatory: r.mandatory,
      publishedAt: r.publishedAt,
      // The version in the address means a CDN can never hand out an older cached copy.
      downloadPath: `/api/v1/downloads/${r.app}/latest.apk?v=${r.versionCode}`,
    };
  }

  private sendRelease(r: any, res: Response) {
    const file = join(releasesDir(), r.fileName);
    if (!existsSync(file)) throw new NotFoundException('This build is not available right now');
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Length', String(statSync(file).size));
    res.setHeader('Content-Disposition', `attachment; filename="zana-${r.app}-${r.versionName}.apk"`);
    res.setHeader('Cache-Control', 'no-cache');
    return createReadStream(file).pipe(res);
  }

  /** The app store listing: newest active build of each app. */
  @Get('apps')
  async apps() {
    const out: any[] = [];
    for (const app of APPS) {
      if (UNLISTED.has(app)) continue;
      const r = await this.latest(app);
      if (r) out.push(this.view(r));
    }
    return out;
  }

  @Get(':app/latest.apk')
  async latestApk(@Param('app') app: string, @Res() res: Response) {
    assertApp(app);
    const r = await this.latest(app);
    if (!r) throw new NotFoundException('No build published yet');
    return this.sendRelease(r, res);
  }

  /** Asked by the installed app: is there a newer build than the one I am running? */
  @Get(':app/update')
  async update(@Param('app') app: string, @Query('versionCode') vc?: string) {
    assertApp(app);
    const current = Number.parseInt(vc ?? '0', 10) || 0;
    const r = await this.latest(app);
    if (!r || r.versionCode <= current) return { updateAvailable: false };
    // A mandatory flag counts if any build newer than the installed one is mandatory.
    const mandatoryNewer = await this.prisma.appRelease.count({
      where: { app, active: true, mandatory: true, versionCode: { gt: current } },
    });
    return { ...this.view(r), updateAvailable: true, mandatory: mandatoryNewer > 0 };
  }

  /**
   * Publish a build. Called by the GitHub build workflow with the release token
   * (or by an admin). The APK is sent as the raw request body.
   */
  @Put(':app/publish')
  async publish(
    @Param('app') app: string,
    @Query('versionName') versionName: string,
    @Query('versionCode') versionCode: string,
    @Query('mandatory') mandatory: string,
    @Query('notes') notes: string,
    @Req() req: Request,
  ) {
    assertApp(app);
    const token = process.env.RELEASE_PUBLISH_TOKEN;
    const sent = String(req.headers['x-release-token'] ?? '');
    const ok = !!token && sent.length === token.length && timingSafeEqual(Buffer.from(sent), Buffer.from(token));
    if (!ok) throw new UnauthorizedException('Invalid release token');
    const code = Number.parseInt(versionCode, 10);
    if (!versionName || !Number.isFinite(code) || code <= 0) throw new BadRequestException('versionName and versionCode are required');

    const dir = releasesDir();
    const fileName = `${app}-${code}.apk`;
    const tmp = join(dir, `${fileName}.part`);
    const hash = createHash('sha256');
    let size = 0;
    await new Promise<void>((done, fail) => {
      const out = createWriteStream(tmp);
      req.on('data', (c: Buffer) => {
        size += c.length;
        if (size > MAX_APK_BYTES) { req.destroy(new Error('APK too large')); return; }
        hash.update(c);
      });
      req.on('error', fail);
      out.on('error', fail);
      out.on('finish', () => done());
      req.pipe(out);
    }).catch((e) => { try { unlinkSync(tmp); } catch {} throw new BadRequestException(String(e?.message ?? e)); });
    if (size < 100_000) { try { unlinkSync(tmp); } catch {} throw new BadRequestException('That does not look like an APK'); }
    renameSync(tmp, join(dir, fileName));

    const data = {
      versionName, sizeBytes: size, sha256: hash.digest('hex'), fileName,
      notes: notes ? String(notes).slice(0, 2000) : null,
      mandatory: mandatory === 'true', active: true,
    };
    const rel = await this.prisma.appRelease.upsert({
      where: { app_versionCode: { app, versionCode: code } },
      create: { app, versionCode: code, ...data },
      update: data,
    });
    return this.view(rel);
  }

  // ── Admin controls ──────────────────────────────────────────────────────
  @Get('admin/releases')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'STAFF')
  list() {
    return this.prisma.appRelease.findMany({ orderBy: [{ app: 'asc' }, { versionCode: 'desc' }], take: 100 });
  }

  @Patch('admin/releases/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  async edit(@Param('id') id: string, @Body() body: { mandatory?: boolean; active?: boolean; notes?: string }) {
    const data: any = {};
    if (typeof body.mandatory === 'boolean') data.mandatory = body.mandatory;
    if (typeof body.active === 'boolean') data.active = body.active;
    if (typeof body.notes === 'string') data.notes = body.notes.slice(0, 2000);
    return this.prisma.appRelease.update({ where: { id }, data });
  }
}
