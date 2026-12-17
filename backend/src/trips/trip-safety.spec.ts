import { TripSafetyService } from './trip-safety.service';

function setup(store = new Map<string, string>()) {
  const redis = {
    get: jest.fn(async (k: string) => store.get(k) ?? null),
    setIfAbsent: jest.fn(async (k: string, v: string) => (store.has(k) ? false : (store.set(k, v), true))),
    incr: jest.fn(async () => 1),
  };
  return { redis, store, safety: new TripSafetyService({} as any, redis as any, {} as any) };
}

describe('pickup PIN', () => {
  it('refuses to start without a PIN even if the passenger app never fetched one', async () => {
    const { safety, store } = setup();
    await expect(safety.checkPin('t1')).rejects.toThrow('PIN_REQUIRED');
    expect(store.get('trip:pin:t1')).toMatch(/^\d{4}$/);
  });

  it('accepts only the passenger PIN', async () => {
    const { safety } = setup(new Map([['trip:pin:t1', '1234']]));
    await expect(safety.checkPin('t1', '0000')).rejects.toThrow('WRONG_PIN');
    await expect(safety.checkPin('t1', '1234')).resolves.toBeUndefined();
  });

  it('does not let the ride start when Redis is down', async () => {
    const { safety, redis } = setup();
    redis.get.mockRejectedValue(new Error('redis down'));
    await expect(safety.checkPin('t1', '1234')).rejects.toThrow('redis down');
  });
});
