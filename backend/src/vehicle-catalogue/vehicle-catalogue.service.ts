import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { StorageService } from '../deliveries/storage.service';

export interface CatalogueVehicle { id: string; make: string; model: string; bodyType: string }
interface CatalogueFile { version: number; bodyTypes: { id: string; label: string }[]; vehicles: CatalogueVehicle[] }

// Bundled vehicle pictures. They ship inside the backend and are copied to
// Bunny.net once (per version) so apps load them from the CDN. A new picture
// set = a new `version` in catalogue.json, which gives it a fresh CDN path
// and so never collides with a cached older copy.
@Injectable()
export class VehicleCatalogueService implements OnApplicationBootstrap {
  private readonly logger = new Logger(VehicleCatalogueService.name);
  private readonly root = join(process.cwd(), 'assets', 'vehicle-library');
  private readonly data: CatalogueFile;

  constructor(private storage: StorageService) {
    const file = join(this.root, 'catalogue.json');
    this.data = existsSync(file)
      ? (JSON.parse(readFileSync(file, 'utf8')) as CatalogueFile)
      : { version: 0, bodyTypes: [], vehicles: [] };
  }

  private cdnPath(id: string) { return `vehicle-library/v${this.data.version}/${id}.webp`; }

  list() {
    const ready = this.storage.isConfigured;
    return {
      version: this.data.version,
      bodyTypes: this.data.bodyTypes,
      vehicles: this.data.vehicles.map((v) => ({
        ...v,
        imageUrl: ready ? this.storage.publicUrl(this.cdnPath(v.id)) : null,
      })),
    };
  }

  // Finds the library entry for a driver's "Make Model" text (case-insensitive).
  match(vehicleText?: string | null): CatalogueVehicle | null {
    const t = (vehicleText ?? '').trim().toLowerCase();
    if (!t) return null;
    return this.data.vehicles.find((v) => `${v.make} ${v.model}`.toLowerCase() === t) ?? null;
  }

  onApplicationBootstrap() {
    // Runs in the background: a slow or failing CDN must never delay start-up.
    void this.syncToCdn().catch((e) => this.logger.error(`Vehicle picture sync failed: ${e?.message ?? e}`));
  }

  async syncToCdn() {
    if (!this.storage.isConfigured || !this.data.vehicles.length) return;
    let uploaded = 0;
    for (const v of this.data.vehicles) {
      const path = this.cdnPath(v.id);
      if (await this.storage.publicFileExists(path)) continue;
      const local = join(this.root, 'webp', `${v.id}.webp`);
      if (!existsSync(local)) { this.logger.warn(`Missing bundled picture: ${v.id}`); continue; }
      if (await this.storage.putPublicFile(path, readFileSync(local))) uploaded++;
    }
    if (uploaded) this.logger.log(`[BUNNY] Uploaded ${uploaded} vehicle pictures (v${this.data.version})`);
  }
}
