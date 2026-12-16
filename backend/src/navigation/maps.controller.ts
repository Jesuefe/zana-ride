import { Body, Controller, Get, Logger, Param, Post, Res } from '@nestjs/common';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import type { Response } from 'express';

/**
 * Zana Maps tiles. The Rwanda vector map lives in one PMTiles file served by our tile
 * container (go-pmtiles). This exposes it to the apps as ordinary z/x/y tiles, so the
 * map needs no special browser features or extra public hostname. Public OpenStreetMap data only.
 */
@Controller('maps')
@SkipThrottle({ short: true, long: true }) // tiles come in bursts; the app throttlers are named short/long
export class MapsController {
  private base = (process.env.TILES_URL || 'http://zana-tiles:8080').replace(/\/$/, '');

  private log = new Logger('ZanaMapClient');

  /** The driver app reports how the map is doing, so problems on real phones can be read from the server log. */
  @Post('log')
  @SkipThrottle({ short: false, long: false })
  @Throttle({ short: { limit: 10, ttl: 1000 }, long: { limit: 60, ttl: 60000 } })
  report(@Body() body: any, @Res() res: Response) {
    try {
      const line = JSON.stringify({ stage: String(body?.stage ?? '').slice(0, 40), msg: String(body?.msg ?? '').slice(0, 300), ua: String(body?.ua ?? '').slice(0, 160) });
      this.log.warn(line);
    } catch { /* never fail the app over a log line */ }
    return res.status(204).end();
  }

  @Get('health')
  async health(@Res() res: Response) {
    try {
      const r = await fetch(`${this.base}/rwanda/metadata`, { signal: AbortSignal.timeout(3000) });
      return res.status(r.ok ? 200 : 503).json({ ok: r.ok });
    } catch {
      return res.status(503).json({ ok: false });
    }
  }

  @Get('tiles/:z/:x/:file')
  async tile(@Param('z') z: string, @Param('x') x: string, @Param('file') file: string, @Res() res: Response) {
    const y = file.replace(/\.(mvt|pbf)$/, '');
    if (![z, x, y].every((v) => /^\d{1,8}$/.test(v)) || Number(z) > 22) return res.status(400).end();
    try {
      const up = await fetch(`${this.base}/rwanda/${z}/${x}/${y}.mvt`, { signal: AbortSignal.timeout(8000) });
      if (up.status === 204 || up.status === 404) return res.status(204).end(); // empty tile: nothing to draw
      if (!up.ok) return res.status(502).end();
      const buf = Buffer.from(await up.arrayBuffer());
      res.status(200);
      res.setHeader('Content-Type', 'application/x-protobuf');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.end(buf);
    } catch {
      return res.status(502).end();
    }
  }
}
