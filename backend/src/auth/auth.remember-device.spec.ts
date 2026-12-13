import * as bcrypt from 'bcryptjs';
import { AuthService } from './auth.service';

jest.mock('@nestjs/schedule', () => ({ Cron: () => () => undefined, CronExpression: {} }));

describe('remember this device after a password sign-in', () => {
  async function signIn(extra: Record<string, unknown>, remember = true) {
    const user = { id: 'u1', phone: '+250788000000', role: 'CUSTOMER', status: 'ACTIVE', password: await bcrypt.hash('secret123', 4), ...extra };
    const created: any[] = [];
    const prisma = {
      user: { findFirst: async () => user },
      staffMember: { findUnique: async () => ({ accessRole: 'OPERATIONS', active: true }) },
      trustedDevice: { findMany: async () => [], create: async (args: any) => { created.push(args.data); } },
    };
    const redis = { get: async () => null, del: async () => undefined, incr: async () => 1, set: async () => undefined };
    const service: any = Object.create(AuthService.prototype);
    Object.assign(service, { prisma, redis, jwt: { sign: () => 'session' } });
    const result = await service.login(user.phone, 'secret123', { remember });
    return { result, created };
  }

  it('issues a device token and stores only its hash', async () => {
    const { result, created } = await signIn({});
    expect(result.deviceToken).toHaveLength(64);
    expect(created[0].tokenHash).not.toBe(result.deviceToken);
    expect(result.user.password).toBeUndefined();
  });

  it('issues none when the box is unticked', async () => {
    expect((await signIn({}, false)).created).toHaveLength(0);
  });

  it('never remembers staff, admins, suspended accounts or temporary passwords', async () => {
    for (const extra of [{ role: 'STAFF' }, { role: 'ADMIN', adminTotpEnabled: false }, { status: 'SUSPENDED' }, { mustChangePassword: true }]) {
      if (extra.role === 'ADMIN') (extra as any).status = 'ACTIVE';
      const service = signIn(extra);
      const { created } = await service.catch(() => ({ created: [] as any[] }));
      expect(created).toHaveLength(0);
    }
  });
});
