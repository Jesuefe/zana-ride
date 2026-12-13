import { AuthService } from './auth.service';

const PHONE = '+250781234567';

function build(user: any = null, env: Record<string, string> = { OTP_PROVIDER: 'otpbird', OTPBIRD_API_KEY: 'k', OTPBIRD_BRAND_ID: 'b' }) {
  const store = new Map<string, string>();
  const email = { sendVerificationCode: jest.fn().mockResolvedValue({ sent: true }) };
  const service = new AuthService(
    { user: { findUnique: jest.fn(({ where }) => Promise.resolve(where.phone ? user : null)) } } as any,
    {} as any,
    { get: (k: string) => env[k] } as any,
    {
      incr: jest.fn().mockResolvedValue(1),
      set: jest.fn((k, v) => { store.set(k, v); return Promise.resolve(); }),
      get: jest.fn((k) => Promise.resolve(store.get(k) ?? null)),
      del: jest.fn(),
    } as any,
    email as any,
    {} as any,
  );
  const saved = () => JSON.parse(store.get(`otp:${PHONE}`)!);
  return { service, email, saved };
}

const otpBird = (ok: boolean) =>
  jest.spyOn(global, 'fetch').mockResolvedValue({ ok, status: ok ? 200 : 422, json: async () => ({ success: ok }) } as any);

describe('verification code channel', () => {
  afterEach(() => jest.restoreAllMocks());

  it('uses WhatsApp and skips email, without treating the typed email as proven', async () => {
    otpBird(true);
    const { service, email, saved } = build();
    await expect(service.requestOtp(PHONE, 'a@b.com')).resolves.toEqual({ sent: true, channel: 'whatsapp' });
    expect(email.sendVerificationCode).not.toHaveBeenCalled();
    expect(saved().email).toBeUndefined();
  });

  it('emails the code when WhatsApp cannot reach the number', async () => {
    otpBird(false);
    const { service, email, saved } = build();
    await expect(service.requestOtp(PHONE, 'a@b.com')).resolves.toEqual({ sent: true, channel: 'email' });
    expect(email.sendVerificationCode).toHaveBeenCalledWith('a@b.com', saved().code);
  });

  it('only ever emails an existing account at its own address', async () => {
    otpBird(false);
    const { service, email } = build({ email: 'owner@zana.rw' });
    await service.requestOtp(PHONE, 'attacker@evil.com');
    expect(email.sendVerificationCode.mock.calls[0][0]).toBe('owner@zana.rw');
  });

  it('asks for an email when WhatsApp fails and there is none', async () => {
    otpBird(false);
    const { service } = build();
    await expect(service.requestOtp(PHONE)).rejects.toThrow('EMAIL_REQUIRED');
  });

  it('goes straight to email when the person asks for it', async () => {
    const fetchSpy = otpBird(true);
    const { service } = build({ email: 'owner@zana.rw' });
    await expect(service.requestOtp(PHONE, undefined, true)).resolves.toEqual({ sent: true, channel: 'email' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
