import { overallLevel, shouldPush, sha256 } from './shield.rules';

describe('shield rules', () => {
  it('rates the overall level', () => {
    expect(overallLevel({ high1h: 0, sourcesDown: 0 })).toBe('GREEN');
    expect(overallLevel({ high1h: 2, sourcesDown: 0 })).toBe('AMBER');
    expect(overallLevel({ high1h: 5, sourcesDown: 0 })).toBe('RED');
    expect(overallLevel({ high1h: 0, sourcesDown: 1 })).toBe('RED');
  });
  it('only wakes phones for urgent events', () => {
    expect(shouldPush('HIGH', 'AUTO_BLOCK')).toBe(true);
    expect(shouldPush('WARN', 'AUTH_FAIL')).toBe(false);
    expect(shouldPush('HIGH', 'ADMIN_BLOCK')).toBe(false);
  });
  it('hashes codes', () => { expect(sha256('a')).toHaveLength(64); });
});
