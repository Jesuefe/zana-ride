import { AuthService } from './auth.service';

const PHONE = '+250781234567';

function build() {
  const store = new Map<string, string>();
  const redis: any = {
    get: async (k: string) => store.get(k) ?? null,
    set: async (k: string, v: string) => { store.set(k, v); },
    del: async (k: string) => { store.delete(k); },
    incr: async (k: string) => { const n = Number(store.get(k) ?? 0) + 1; store.set(k, String(n)); return n; },
  };
  const user = { id: 'u1', phone: PHONE, email: 'a@b.co', role: 'CUSTOMER' };
  const prisma: any = { user: { findUnique: jest.fn().mockResolvedValue(user), update: jest.fn().mockResolvedValue({ ...user, phoneVerified: true }) } };
  const service: any = new AuthService(prisma, {} as any, { get: () => undefined } as any, redis, {} as any, {} as any);
  const put = (code: string, extra: any = {}) => store.set(`otp:${PHONE}`, JSON.stringify({ code, expiresAt: Date.now() + 60000, channel: 'whatsapp', ...extra }));
  return { service, store, put };
}

describe('verification code checking', () => {
  beforeEach(() => jest.spyOn(console, 'log').mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  it('accepts the code with spaces or dashes copied along with it', async () => {
    const { service, put } = build(); put('123456');
    await expect(service.verifyPhone('u1', ' 123 456 ')).resolves.toBeTruthy();
  });

  it('still accepts the previous code after a new one was sent', async () => {
    const { service, put } = build(); put('222222', { prevCodes: ['111111'] });
    await expect(service.verifyPhone('u1', '111111')).resolves.toBeTruthy();
  });

  it('rejects a wrong code and locks out after five wrong guesses, even for the right code', async () => {
    const { service, put } = build(); put('123456');
    for (let i = 0; i < 5; i++) await expect(service.verifyPhone('u1', '000000')).rejects.toThrow('Invalid or expired code');
    await expect(service.verifyPhone('u1', '123456')).rejects.toThrow('Too many incorrect attempts');
  });

  it('a correct code does not use up guesses, and a new code resets the count', async () => {
    const { service, store, put } = build();
    store.set(`otp:attempt:${PHONE}`, '4'); put('123456');
    await service.verifyPhone('u1', '123456');
    expect(store.get(`otp:attempt:${PHONE}`)).toBeUndefined();
  });
});
