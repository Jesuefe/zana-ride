import { Controller, Get, Headers, Res } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import { Readable } from 'stream';

/**
 * Zana Maps tiles. The Rwanda vector map is one PMTiles file on our own server; the
 * app reads it with HTTP Range requests. This proxies those requests to the tile
 * container so the map needs no extra public hostname. Tiles contain only public
 * OpenStreetMap data.
 */
@Controller('maps')
@SkipThrottle()
export class MapsController {
  private base = (process.env.TILES_URL || 'http://zana-tiles').replace(/\/$/, '');

  @Get('health')
  async health(@Res() res: Response) {
    try {
      const r = await fetch(`${this.base}/rwanda.pmtiles`, { method: 'HEAD', signal: AbortSignal.timeout(3000) });
      return res.status(r.ok ? 200 : 503).json({ ok: r.ok });
    } catch {
      return res.status(503).json({ ok: false });
    }
  }

  @Get('rwanda.pmtiles')
  async tiles(@Headers('range') range: string | undefined, @Res() res: Response) {
    try {
      const up = await fetch(`${this.base}/rwanda.pmtiles`, {
        headers: range ? { Range: range } : {},
        signal: AbortSignal.timeout(15000),
      });
      res.status(up.status);
      for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag']) {
        const v = up.headers.get(h);
        if (v) res.setHeader(h, v);
      }
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, ETag');
      if (!up.body) return res.end();
      Readable.fromWeb(up.body as any).pipe(res);
    } catch {
      res.status(502).json({ message: 'Map tiles are not available right now' });
    }
  }
}
