import { RolesGuard, ROLES_KEY } from '../auth/roles.guard';

describe('who may refund a packaging charge', () => {
  const allowed = (accessRole: string) => {
    const reflector = { getAllAndOverride: (key: string) => (key === ROLES_KEY ? ['ADMIN', 'STAFF'] : undefined) };
    const request = { user: { role: 'STAFF', accessRole }, method: 'POST', path: '/api/v1/admin/packaging/lines/abc/refund' };
    return new RolesGuard(reflector as any).canActivate({
      getHandler: () => ({}), getClass: () => ({}), switchToHttp: () => ({ getRequest: () => request }),
    } as any);
  };

  it('lets finance and no other staff role', () => {
    expect(allowed('FINANCE')).toBe(true);
    for (const role of ['OPERATIONS', 'INVENTORY_MANAGER', 'CUSTOMER_SUPPORT', 'DRIVER_OPERATIONS', 'MARKET_OPERATIONS']) {
      expect(allowed(role)).toBe(false);
    }
  });
});
