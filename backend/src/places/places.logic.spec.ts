import { cleanName, cleanNote, DRIVER_SUGGEST, PLACE_CATEGORIES } from './places.logic';

describe('places rules', () => {
  it('lets drivers suggest only a safe subset of categories', () => {
    for (const c of DRIVER_SUGGEST) expect(PLACE_CATEGORIES).toContain(c);
    expect(DRIVER_SUGGEST).not.toContain('HOSPITAL' as any);
  });
  it('cleans names and notes', () => {
    expect(cleanName('  <b>Kigali   Heights</b> ')).toBe('bKigali Heights/b');
    expect(cleanName('x'.repeat(200)).length).toBe(80);
    expect(cleanNote('   ')).toBeNull();
    expect(cleanNote('Wait at the blue gate')).toBe('Wait at the blue gate');
  });
});
