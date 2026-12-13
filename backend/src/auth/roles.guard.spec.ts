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
});