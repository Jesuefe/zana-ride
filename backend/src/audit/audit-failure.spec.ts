jest.mock('../prisma/prisma.service', () => ({ PrismaService: class {} }));
import { classifyFailure } from './audit-failure.recorder';

const req = (over: any = {}) => ({ method: 'POST', originalUrl: '/api/v1/admin/staff', requestId: 'r1', ip: '1.2.3.4', headers: { 'user-agent': 'ua' }, user: { sub: 'u1', role: 'STAFF' }, ...over });

describe('classifyFailure', () => {
  it('records a 403 on an admin route as DENIED with the employee as actor', () => {
    const e = classifyFailure(req(), 403, 'Forbidden resource')!;
    expect(e).toMatchObject({ action: 'PERMISSION_DENIED', result: 'DENIED', actorType: 'EMPLOYEE', actorId: 'u1', requestId: 'r1' });
  });
  it('marks an admin performing the call as ADMIN and a customer reaching a staff route as USER', () => {
    expect(classifyFailure(req({ user: { sub: 'a', role: 'ADMIN' } }), 403, '')!.actorType).toBe('ADMIN');
    expect(classifyFailure(req({ user: { sub: 'c', role: 'CUSTOMER' } }), 403, '')!.actorType).toBe('USER');
  });
  it('records failed logins and TOTP failures under /auth without free text or phone numbers', () => {
    const login = classifyFailure(req({ originalUrl: '/api/v1/auth/login', user: undefined }), 401, 'Invalid phone +250788000000')!;
    expect(login).toMatchObject({ action: 'LOGIN_FAILED', result: 'FAILURE', actorId: null });
    expect(JSON.stringify(login)).not.toContain('250788');
    const totp = classifyFailure(req({ originalUrl: '/api/v1/auth/admin/totp/verify', user: undefined }), 401, 'INVALID_AUTHENTICATOR_CODE')!;
    expect(totp.action).toBe('TOTP_FAILED'); expect((totp.metadata as any).code).toBe('INVALID_AUTHENTICATOR_CODE');
  });
  it('records a failed admin write as FAILURE, never as success', () => {
    const e = classifyFailure(req({ method: 'PATCH' }), 500, 'boom')!;
    expect(e.result).toBe('FAILURE'); expect(e.action).toBe('ADMIN_API_PATCH_FAILED');
  });
  it('ignores successes, customer API errors and ordinary admin read errors', () => {
    expect(classifyFailure(req(), 200, '')).toBeNull();
    expect(classifyFailure(req({ originalUrl: '/api/v1/rides', method: 'POST' }), 400, 'x')).toBeNull();
    expect(classifyFailure(req({ method: 'GET' }), 404, 'Not found')).toBeNull();
  });
});
