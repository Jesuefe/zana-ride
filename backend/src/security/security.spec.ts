import { THRESHOLDS, Window, autoBlockReason, blockDuration, clientIp, isProtectedIp } from './security.rules';

describe('security rules', () => {
  it('takes the visitor address from Cloudflare first', () => {
    expect(clientIp({ headers: { 'cf-connecting-ip': '41.1.2.3', 'x-forwarded-for': '9.9.9.9' }, ip: '172.18.0.5' })).toBe('41.1.2.3');
    expect(clientIp({ headers: { 'x-forwarded-for': '8.8.8.8, 172.18.0.2' }, ip: '172.18.0.5' })).toBe('8.8.8.8');
    expect(clientIp({ headers: {}, ip: '5.5.5.5' })).toBe('5.5.5.5');
  });
  it('never blocks internal addresses', () => {
    for (const ip of ['127.0.0.1', '::1', '10.0.0.4', '172.18.0.1', '192.168.1.9', '::ffff:127.0.0.1', 'unknown']) expect(isProtectedIp(ip)).toBe(true);
    for (const ip of ['41.186.1.1', '158.220.125.172', '8.8.8.8']) expect(isProtectedIp(ip)).toBe(false);
  });
  it('blocks only after real abuse', () => {
    expect(autoBlockReason(3, 2)).toBeNull();
    expect(autoBlockReason(THRESHOLDS.authFails, 0)).toMatch(/failed sign-in/);
    expect(autoBlockReason(0, THRESHOLDS.rateLimited)).toMatch(/refused for speed/);
  });
  it('blocks longer the second time', () => {
    expect(blockDuration(0)).toBe(THRESHOLDS.blockMs);
    expect(blockDuration(1)).toBe(THRESHOLDS.repeatBlockMs);
  });
  it('counts only recent hits', () => {
    const w = new Window(); const t = 1_000_000;
    w.hit('a', t); w.hit('a', t + 1000); w.hit('a', t + 11 * 60_000);
    expect(w.count('a', t + 11 * 60_000)).toBe(1);
    w.clear('a'); expect(w.count('a', t)).toBe(0);
  });
});
