import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

describe('vehicle catalogue data', () => {
  const root = join(__dirname, '..', '..', 'assets', 'vehicle-library');
  const cat = JSON.parse(readFileSync(join(root, 'catalogue.json'), 'utf8'));

  it('has a picture for every vehicle and a known body type', () => {
    const types = new Set(cat.bodyTypes.map((b: any) => b.id));
    for (const v of cat.vehicles) {
      expect(existsSync(join(root, 'webp', `${v.id}.webp`))).toBe(true);
      expect(types.has(v.bodyType)).toBe(true);
    }
  });

  it('has unique ids and unique make+model pairs', () => {
    const ids = cat.vehicles.map((v: any) => v.id);
    const names = cat.vehicles.map((v: any) => `${v.make} ${v.model}`.toLowerCase());
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(names).size).toBe(names.length);
  });
});
