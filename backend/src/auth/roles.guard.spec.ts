import { RolesGuard, ROLES_KEY } from './roles.guard';

describe('RolesGuard staff access matrix', () => {
  function canActivate(user: any, method: string, path: string, requiredRoles = ['ADMIN', 'STAFF']) {
    const reflector = {
      getAllAndOverride: jest.fn((key: string) => key === ROLES_KEY ? requiredRoles : undefined),
    };
    const request = { user, method, path };
    const context = {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({ getRequest: () => request }),
    };
    return new RolesGuard(reflector as any).canActivate(context as any);
  }

  it('allows customer support to read and update support cases', () => {
    const staff = { role: 'STAFF', accessRole: 'CUSTOMER_SUPPORT' };
    expect(canActivate(staff, 'GET', '/api/v1/admin/support/tickets')).toBe(true);
    expect(canActivate(staff, 'POST', '/api/v1/admin/support/tickets')).toBe(true);
    expect(canActivate(staff, 'PATCH', '/api/v1/admin/support/tickets/ticket-id')).toBe(true);
  });

  it('does not let customer support access financial endpoints', () => {
    const staff = { role: 'STAFF', accessRole: 'CUSTOMER_SUPPORT' };
    expect(canActivate(staff, 'GET', '/api/v1/admin/financial/reconciliation')).toBe(false);
    expect(canActivate(staff, 'POST', '/api/v1/admin/financial/refund')).toBe(false);
  });

  it('does not let other staff roles update support cases', () => {
    expect(canActivate({ role: 'STAFF', accessRole: 'OPERATIONS' }, 'POST', '/api/v1/admin/support/tickets')).toBe(false);
    expect(canActivate({ role: 'STAFF', accessRole: 'DRIVER_OPERATIONS' }, 'PATCH', '/api/v1/admin/support/tickets/ticket-id')).toBe(false);
  });

  it('gives finance staff read-only access to finance data and request-only ZIF disbursements', () => {
    const staff = { role: 'STAFF', accessRole: 'FINANCE' };
    expect(canActivate(staff, 'GET', '/api/v1/admin/financial/reconciliation')).toBe(true);
    expect(canActivate(staff, 'GET', '/api/v1/admin/impact-funds')).toBe(true);
    expect(canActivate(staff, 'GET', '/api/v1/admin/impact-funds/disbursements')).toBe(true);
    expect(canActivate(staff, 'POST', '/api/v1/admin/impact-funds/disbursements')).toBe(true);
    expect(canActivate(staff, 'POST', '/api/v1/admin/impact-funds/disbursements/id/approve')).toBe(false);
    expect(canActivate(staff, 'POST', '/api/v1/admin/impact-funds/disbursements/id/paid')).toBe(false);
    expect(canActivate(staff, 'POST', '/api/v1/admin/expenses')).toBe(false);
    expect(canActivate(staff, 'POST', '/api/v1/admin/support/tickets')).toBe(false);
  });

  it('allows driver operations staff only the scoped driver and vehicle review actions', () => {
    const staff = { role: 'STAFF', accessRole: 'DRIVER_OPERATIONS' };
    expect(canActivate(staff, 'GET', '/api/v1/admin/drivers')).toBe(true);
    expect(canActivate(staff, 'GET', '/api/v1/admin/drivers/driver-id/detail')).toBe(true);
    expect(canActivate(staff, 'GET', '/api/v1/admin/drivers/driver-id/audit')).toBe(true);
    expect(canActivate(staff, 'PATCH', '/api/v1/admin/drivers/driver-id/profile')).toBe(true);
    expect(canActivate(staff, 'PATCH', '/api/v1/admin/drivers/driver-id/review')).toBe(true);
    expect(canActivate(staff, 'PATCH', '/api/v1/admin/drivers/driver-id/vehicles/vehicle-id')).toBe(true);
    expect(canActivate(staff, 'PATCH', '/api/v1/admin/drivers/driver-id/vehicles/vehicle-id/status')).toBe(true);
    expect(canActivate(staff, 'PATCH', '/api/v1/admin/drivers/documents/document-id/verify')).toBe(true);
    expect(canActivate(staff, 'PATCH', '/api/v1/admin/users/user-id/status')).toBe(false);
    expect(canActivate(staff, 'DELETE', '/api/v1/admin/drivers/driver-id')).toBe(false);
    expect(canActivate(staff, 'POST', '/api/v1/admin/drivers/driver-id/vehicles')).toBe(false);
  });

  it('does not let the own-profile route admit paths that merely start the same way', () => {
    for (const accessRole of ['OPERATIONS', 'DRIVER_OPERATIONS', 'MARKET_OPERATIONS', 'CUSTOMER_SUPPORT', 'FINANCE']) {
      const staff = { role: 'STAFF', accessRole };
      expect(canActivate(staff, 'GET', '/api/v1/admin/me')).toBe(true);
      expect(canActivate(staff, 'GET', '/api/v1/admin/merchant-invites')).toBe(false);
      expect(canActivate(staff, 'GET', '/api/v1/admin/merchant-leads')).toBe(false);
      expect(canActivate(staff, 'GET', '/api/v1/admin/media')).toBe(false);
    }
  });

  it('keeps merchant records readable for the roles that have the Merchants page', () => {
    for (const accessRole of ['OPERATIONS', 'DRIVER_OPERATIONS', 'MARKET_OPERATIONS', 'CUSTOMER_SUPPORT']) {
      expect(canActivate({ role: 'STAFF', accessRole }, 'GET', '/api/v1/admin/merchants/id/detail')).toBe(true);
      expect(canActivate({ role: 'STAFF', accessRole }, 'PATCH', '/api/v1/admin/merchants/id/approve')).toBe(false);
    }
    expect(canActivate({ role: 'STAFF', accessRole: 'FINANCE' }, 'GET', '/api/v1/admin/merchants')).toBe(false);
  });

  it('keeps the role decorator as the first authorization boundary', () => {
    expect(canActivate({ role: 'CUSTOMER' }, 'GET', '/api/v1/admin/support/tickets')).toBe(false);
    expect(canActivate({ role: 'ADMIN' }, 'GET', '/api/v1/admin/financial/reconciliation')).toBe(true);
  });

  describe('each staff type reaches what its job needs, and nothing more', () => {
    const roles = ['OPERATIONS', 'DRIVER_OPERATIONS', 'MARKET_OPERATIONS', 'MERCHANT_OPERATIONS', 'CUSTOMER_SUPPORT', 'FINANCE'];
    // [method, path, who may]
    const table: [string, string, string[]][] = [
      ['GET', '/api/v1/admin/support/chats', ['CUSTOMER_SUPPORT']],
      ['POST', '/api/v1/admin/support/chats/c1/messages', ['CUSTOMER_SUPPORT']],
      ['PATCH', '/api/v1/admin/support/chats/c1/complete', ['CUSTOMER_SUPPORT']],
      ['GET', '/api/v1/admin/support/crm/report', ['CUSTOMER_SUPPORT']],
      ['POST', '/api/v1/admin/support/crm/c1/escalate', ['CUSTOMER_SUPPORT']],
      ['GET', '/api/v1/admin/customers/u1/summary', ['CUSTOMER_SUPPORT']],
      ['POST', '/api/v1/admin/deliveries/d1/assign', ['OPERATIONS']],
      ['GET', '/api/v1/admin/deliveries/unassigned', ['OPERATIONS', 'DRIVER_OPERATIONS', 'MARKET_OPERATIONS', 'MERCHANT_OPERATIONS', 'CUSTOMER_SUPPORT']],
      ['GET', '/api/v1/admin/deliveries/d1/candidates', ['OPERATIONS', 'DRIVER_OPERATIONS', 'MARKET_OPERATIONS', 'MERCHANT_OPERATIONS', 'CUSTOMER_SUPPORT']],
      ['POST', '/api/v1/admin/ride-dispatch/requests/r1/assign', ['OPERATIONS']],
      ['GET', '/api/v1/admin/ride-dispatch/overview', ['OPERATIONS']],
      ['POST', '/api/v1/admin/ops-fixes/orders/o1/status', ['OPERATIONS']],
      ['POST', '/api/v1/admin/ops-fixes/orders/o1/cancel', ['OPERATIONS']],
      ['POST', '/api/v1/admin/ops-fixes/deliveries/d1/status', ['OPERATIONS']],
      ['POST', '/api/v1/admin/ops-fixes/deliveries/d1/reassign', ['OPERATIONS']],
      ['GET', '/api/v1/admin/drivers/documents/x1/file', ['DRIVER_OPERATIONS']],
      ['PATCH', '/api/v1/admin/merchants/m1/suspend', ['MERCHANT_OPERATIONS']],
      ['PATCH', '/api/v1/admin/products/p1/review', ['MERCHANT_OPERATIONS']],
      ['GET', '/api/v1/admin/packaging/overview', ['MERCHANT_OPERATIONS']],
      ['POST', '/api/v1/admin/packaging/requests/r1/approve', ['MERCHANT_OPERATIONS']],
      ['POST', '/api/v1/admin/onboarding/merchant', ['MERCHANT_OPERATIONS']],
      ['DELETE', '/api/v1/admin/products/p1', []],
      ['PATCH', '/api/v1/admin/deliveries/d1/status', []],
      ['PATCH', '/api/v1/admin/drivers/u1/approve', ['DRIVER_OPERATIONS']],
      ['PATCH', '/api/v1/admin/drivers/u1/suspend', ['DRIVER_OPERATIONS']],
      ['POST', '/api/v1/admin/onboarding/driver', ['DRIVER_OPERATIONS']],
      ['PATCH', '/api/v1/admin/merchants/m1/approve', ['MERCHANT_OPERATIONS']],
      ['PATCH', '/api/v1/admin/agents/a1', ['MARKET_OPERATIONS']],
      ['GET', '/api/v1/admin/financial', ['FINANCE']],
      ['POST', '/api/v1/admin/performance/heartbeat', ['OPERATIONS', 'DRIVER_OPERATIONS', 'MARKET_OPERATIONS', 'MERCHANT_OPERATIONS', 'CUSTOMER_SUPPORT', 'FINANCE']],
      ['GET', '/api/v1/admin/performance/my', ['OPERATIONS', 'DRIVER_OPERATIONS', 'MARKET_OPERATIONS', 'MERCHANT_OPERATIONS', 'CUSTOMER_SUPPORT', 'FINANCE']],
      ['GET', '/api/v1/admin/performance/my/disputes', ['OPERATIONS', 'DRIVER_OPERATIONS', 'MARKET_OPERATIONS', 'MERCHANT_OPERATIONS', 'CUSTOMER_SUPPORT', 'FINANCE']],
      ['POST', '/api/v1/admin/performance/my/disputes', ['OPERATIONS', 'DRIVER_OPERATIONS', 'MARKET_OPERATIONS', 'MERCHANT_OPERATIONS', 'CUSTOMER_SUPPORT', 'FINANCE']],
      ['GET', '/api/v1/admin/performance/gates', []],
      ['GET', '/api/v1/admin/performance/qa/sample', []],
      ['PUT', '/api/v1/admin/performance/disputes/abc', []],
      ['GET', '/api/v1/admin/performance/overview', []],
      ['GET', '/api/v1/admin/security/overview', []],
      ['POST', '/api/v1/admin/security/block', []],
      ['GET', '/api/v1/admin/retention/overview', []],
      ['GET', '/api/v1/admin/retention/customers', []],
      ['GET', '/api/v1/admin/retention/campaigns', []],
      ['GET', '/api/v1/admin/referrals', []],
      ['POST', '/api/v1/admin/referrals/abc/decide', []],
      ['POST', '/api/v1/admin/retention/campaigns', []],
      ['PUT', '/api/v1/admin/performance/rules', []],
      ['GET', '/api/v1/admin/performance/staff/u1', []],
      ['GET', '/api/v1/admin/team-requests/counts', ['OPERATIONS', 'DRIVER_OPERATIONS', 'MARKET_OPERATIONS', 'MERCHANT_OPERATIONS', 'CUSTOMER_SUPPORT', 'FINANCE']],
      ['POST', '/api/v1/admin/team-requests/chat/c1', ['OPERATIONS', 'DRIVER_OPERATIONS', 'MARKET_OPERATIONS', 'MERCHANT_OPERATIONS', 'CUSTOMER_SUPPORT', 'FINANCE']],
      ['DELETE', '/api/v1/admin/users/u1', []],
      ['PUT', '/api/v1/admin/support/crm/sla', ['CUSTOMER_SUPPORT']],
    ];
    for (const [method, path, allowed] of table) {
      it(`${method} ${path}`, () => {
        for (const accessRole of roles) {
          expect({ accessRole, ok: canActivate({ role: 'STAFF', accessRole }, method, path) }).toEqual({ accessRole, ok: allowed.includes(accessRole) });
        }
      });
    }
  });

  it('lets someone who holds two sections do the work of both, and nothing else', () => {
    const staff = { role: 'STAFF', accessRole: 'DRIVER_OPERATIONS', accessRoles: ['DRIVER_OPERATIONS', 'CUSTOMER_SUPPORT'] };
    expect(canActivate(staff, 'PATCH', '/api/v1/admin/drivers/driver-id/review')).toBe(true);
    expect(canActivate(staff, 'POST', '/api/v1/admin/support/tickets')).toBe(true);
    expect(canActivate(staff, 'GET', '/api/v1/admin/financial/reconciliation')).toBe(false);
    expect(canActivate(staff, 'PATCH', '/api/v1/admin/users/user-id/status')).toBe(false);
  });

  it('still treats a person with one section as before', () => {
    const staff = { role: 'STAFF', accessRole: 'DRIVER_OPERATIONS', accessRoles: ['DRIVER_OPERATIONS'] };
    expect(canActivate(staff, 'POST', '/api/v1/admin/support/tickets')).toBe(false);
  });
});