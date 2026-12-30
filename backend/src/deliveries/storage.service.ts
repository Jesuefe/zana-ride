import { Injectable, BadGatewayException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomUUID } from 'crypto';

// Wraps Bunny.net Storage. Package photos are short-lived by design — they
// exist so a driver knows what they're collecting, not as a permanent record —
// so they're deleted a week after the delivery is confirmed.
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);

  constructor(private config: ConfigService) {}

  private get zone() {
    return this.config.get<string>('BUNNY_STORAGE_ZONE') ?? '';
  }

  private get accessKey() {
    return this.config.get<string>('BUNNY_ACCESS_KEY') ?? '';
  }

  private get host() {
    // Region-specific endpoints (e.g. ny.storage.bunnycdn.com) — falls back
    // to the default Falkenstein host when no region is configured.
    const region = this.config.get<string>('BUNNY_REGION');
    return region ? `https://${region}.storage.bunnycdn.com` : 'https://storage.bunnycdn.com';
  }

  private get publicBase() {
    // The pull-zone URL images are actually served from.
    return this.config.get<string>('BUNNY_PULL_ZONE_URL') ?? '';
  }

  get isConfigured() {
    return Boolean(this.zone && this.accessKey && this.publicBase);
  }

  // Accepts a base64 data URL from the client (already compressed browser-side)
  // and stores it, returning the public CDN URL.
  async uploadPackageImage(base64DataUrl: string): Promise<string | null> {
    if (!this.isConfigured) {
      this.logger.warn('Bunny.net storage not configured — skipping image upload');
      return null;
    }

    const match = /^data:(image\/[a-zA-Z+]+);base64,(.+)$/.exec(base64DataUrl);
    if (!match) throw new BadGatewayException('Invalid image data');

    const extension = match[1].split('/')[1].replace('jpeg', 'jpg');
    const buffer = Buffer.from(match[2], 'base64');
    const path = `packages/${randomUUID()}.${extension}`;

    const res = await fetch(`${this.host}/${this.zone}/${path}`, {
      method: 'PUT',
      headers: { AccessKey: this.accessKey, 'Content-Type': 'application/octet-stream' },
      body: new Uint8Array(buffer),
    });

    if (!res.ok) {
      const body = await res.text();
      this.logger.error(`Bunny upload failed: ${res.status} ${body}`);
      throw new BadGatewayException('Could not upload the package image');
    }

    return `${this.publicBase.replace(/\/$/, '')}/${path}`;
  }


  // Generic image upload — used for merchant products, logos, avatars.
  // `folder` keeps things tidy in the storage zone (e.g. "products").
  async uploadImage(base64DataUrl: string, folder = 'uploads'): Promise<string | null> {
    if (!this.isConfigured) {
      this.logger.warn('Bunny.net storage not configured — skipping image upload');
      return null;
    }

    const match = /^data:(image\/[a-zA-Z+]+);base64,(.+)$/.exec(base64DataUrl);
    if (!match) throw new BadGatewayException('Invalid image data');

    const extension = match[1].split('/')[1].replace('jpeg', 'jpg');
    const buffer = Buffer.from(match[2], 'base64');
    const path = `${folder}/${randomUUID()}.${extension}`;

    const res = await fetch(`${this.host}/${this.zone}/${path}`, {
      method: 'PUT',
      headers: { AccessKey: this.accessKey, 'Content-Type': 'application/octet-stream' },
      body: new Uint8Array(buffer),
    });

    if (!res.ok) {
      const body = await res.text();
      this.logger.error(`Bunny upload failed: ${res.status} ${body}`);
      throw new BadGatewayException('Could not upload the image');
    }

    const url = `${this.publicBase.replace(/\/$/, '')}/${path}`;
    this.logger.log(`[BUNNY] Uploaded ${path}`);
    return url;
  }

  // ── Public library files (vehicle pictures etc.) ──────────────────────
  // Used by the vehicle catalogue to keep its bundled pictures on the CDN.
  publicUrl(path: string) {
    return `${this.publicBase.replace(/\/$/, '')}/${path}`;
  }

  async publicFileExists(path: string): Promise<boolean> {
    if (!this.isConfigured) return false;
    const res = await fetch(`${this.host}/${this.zone}/${path}`, { method: 'GET', headers: { AccessKey: this.accessKey } });
    return res.ok;
  }

  async putPublicFile(path: string, buffer: Buffer): Promise<boolean> {
    if (!this.isConfigured) return false;
    const res = await fetch(`${this.host}/${this.zone}/${path}`, {
      method: 'PUT',
      headers: { AccessKey: this.accessKey, 'Content-Type': 'application/octet-stream' },
      body: new Uint8Array(buffer),
    });
    if (!res.ok) this.logger.error(`Bunny upload failed for ${path}: ${res.status}`);
    return res.ok;
  }

  // ── Private files (ID documents) ──────────────────────────────────────
  // Identity papers are never given a public link. They go to a private
  // storage zone (BUNNY_PRIVATE_*) that has no pull zone, or to a private/
  // folder of the main zone if no second zone is set up, and are only read
  // back through the API by an admin. The database keeps a "private:<path>"
  // reference instead of a URL.
  private get privateZone() { return this.config.get<string>('BUNNY_PRIVATE_STORAGE_ZONE') || this.zone; }
  private get privateKey() { return this.config.get<string>('BUNNY_PRIVATE_ACCESS_KEY') || this.accessKey; }
  get hasSeparatePrivateZone() { return Boolean(this.config.get<string>('BUNNY_PRIVATE_STORAGE_ZONE') && this.config.get<string>('BUNNY_PRIVATE_ACCESS_KEY')); }
  get privateReady() { return Boolean(this.privateZone && this.privateKey); }

  static isPrivateRef(ref?: string | null) { return Boolean(ref && ref.startsWith('private:')); }

  async uploadPrivate(base64DataUrl: string, folder: string): Promise<string | null> {
    if (!this.privateReady) { this.logger.warn('Bunny.net storage not configured — private upload skipped'); return null; }
    const match = /^data:(image\/[a-zA-Z+]+);base64,(.+)$/.exec(base64DataUrl);
    if (!match) throw new BadGatewayException('Invalid image data');
    const extension = match[1].split('/')[1].replace('jpeg', 'jpg');
    const path = `${this.hasSeparatePrivateZone ? '' : 'private/'}${folder}/${randomUUID()}.${extension}`;
    const res = await fetch(`${this.host}/${this.privateZone}/${path}`, {
      method: 'PUT', headers: { AccessKey: this.privateKey, 'Content-Type': 'application/octet-stream' },
      body: new Uint8Array(Buffer.from(match[2], 'base64')),
    });
    if (!res.ok) { this.logger.error(`Bunny private upload failed: ${res.status} ${await res.text()}`); throw new BadGatewayException('Could not upload the document'); }
    return `private:${path}`;
  }

  // Evidence files (images or PDF) go to the same private area. Returns a private:<path> reference.
  async uploadPrivateFile(base64DataUrl: string, folder: string, maxBytes: number): Promise<string | null> {
    if (!this.privateReady) { this.logger.warn('Bunny.net storage not configured — private upload skipped'); return null; }
    const match = /^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/.exec(base64DataUrl);
    if (!match) throw new BadGatewayException('Only JPG, PNG, WebP or PDF files are accepted');
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length === 0 || buffer.length > maxBytes) throw new BadGatewayException(`File must be under ${Math.round(maxBytes / 1048576)} MB`);
    const extension = match[1] === 'application/pdf' ? 'pdf' : match[1].split('/')[1].replace('jpeg', 'jpg');
    const path = `${this.hasSeparatePrivateZone ? '' : 'private/'}${folder}/${randomUUID()}.${extension}`;
    const res = await fetch(`${this.host}/${this.privateZone}/${path}`, { method: 'PUT', headers: { AccessKey: this.privateKey, 'Content-Type': 'application/octet-stream' }, body: new Uint8Array(buffer) });
    if (!res.ok) { this.logger.error(`Bunny private upload failed: ${res.status} ${await res.text()}`); throw new BadGatewayException('Could not upload the file'); }
    return `private:${path}`;
  }

  async readPrivate(ref: string): Promise<{ data: Buffer; contentType: string }> {
    if (!StorageService.isPrivateRef(ref) || !this.privateReady) throw new BadGatewayException('File storage is not available');
    const path = ref.slice('private:'.length);
    if (path.includes('..')) throw new BadGatewayException('Invalid file reference');
    const res = await fetch(`${this.host}/${this.privateZone}/${path}`, { headers: { AccessKey: this.privateKey } });
    if (!res.ok) throw new BadGatewayException('Could not read the document');
    const ext = path.split('.').pop()?.toLowerCase();
    return { data: Buffer.from(await res.arrayBuffer()), contentType: ext === 'pdf' ? 'application/pdf' : ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg' };
  }


  // ── Raw private buffers + token links (Zana Maps V2) ─────────────────
  async uploadPrivateBuffer(buffer: Buffer, folder: string, extension: string): Promise<string> {
    if (!this.privateReady) throw new BadGatewayException('File storage is not available');
    const path = `${this.hasSeparatePrivateZone ? '' : 'private/'}${folder}/${randomUUID()}.${extension}`;
    const res = await fetch(`${this.host}/${this.privateZone}/${path}`, { method: 'PUT', headers: { AccessKey: this.privateKey, 'Content-Type': 'application/octet-stream' }, body: new Uint8Array(buffer) });
    if (!res.ok) { this.logger.error(`Bunny private upload failed: ${res.status} ${await res.text()}`); throw new BadGatewayException('Could not upload the file'); }
    return `private:${path}`;
  }

  async deletePrivate(ref?: string | null): Promise<void> {
    if (!ref || !StorageService.isPrivateRef(ref) || !this.privateReady) return;
    const path = ref.slice('private:'.length);
    if (path.includes('..')) return;
    const res = await fetch(`${this.host}/${this.privateZone}/${path}`, { method: 'DELETE', headers: { AccessKey: this.privateKey } });
    if (!res.ok && res.status !== 404) this.logger.warn(`Bunny private delete failed for ${path}: ${res.status}`);
  }

  // Short-lived link to a private file. With a token-protected pull zone
  // (BUNNY_PRIVATE_PULL_URL + BUNNY_PRIVATE_TOKEN_KEY) this is a Bunny
  // token-auth URL that expires; without one it returns null and callers
  // fall back to streaming through the API.
  signedUrl(ref: string, ttlSeconds = 600): string | null {
    const base = this.config.get<string>('BUNNY_PRIVATE_PULL_URL');
    const key = this.config.get<string>('BUNNY_PRIVATE_TOKEN_KEY');
    if (!base || !key || !StorageService.isPrivateRef(ref)) return null;
    const path = '/' + ref.slice('private:'.length).replace(/^\/+/, '');
    if (path.includes('..')) return null;
    const expires = Math.floor(Date.now() / 1000) + ttlSeconds;
    const token = createHash('sha256').update(key + path + expires).digest('base64').replace(/\n/g, '').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
    return `${base.replace(/\/$/, '')}${path}?token=${token}&expires=${expires}`;
  }

  status() {
    return { configured: this.isConfigured, privateReady: this.privateReady, separatePrivateZone: this.hasSeparatePrivateZone };
  }

  async deleteByUrl(url: string): Promise<void> {
    if (!this.isConfigured || !url.startsWith(this.publicBase)) return;
    const path = url.slice(this.publicBase.replace(/\/$/, '').length + 1);

    const res = await fetch(`${this.host}/${this.zone}/${path}`, {
      method: 'DELETE',
      headers: { AccessKey: this.accessKey },
    });

    if (!res.ok && res.status !== 404) {
      this.logger.warn(`Bunny delete failed for ${path}: ${res.status}`);
    }
  }
}
