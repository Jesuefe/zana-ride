import { RolesGuard, ROLES_KEY } from '../auth/roles.guard';
import {
  AdminBusinessTypeController,
  AdminPackagingController,
  MerchantPackagingController,
} from './packaging.controller';

function allowed(user: any, method: string, path: string, roles = ['ADMIN', 'STAFF']) {
  const reflector = { getAllAndOverride: (key: string) => (key === ROLES_KEY ? roles : undefined) };
  const context = {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({ getRequest: () => ({ user, method, path: `/api/v1${path}` }) }),
  };
  return new RolesGuard(reflector as any).canActivate(context as any);
}

const staff = (accessRole: string) => ({ role: 'STAFF', accessRole });
const ALL = ['OPERATIONS', 'DRIVER_OPERATIONS', 'MARKET_OPERATIONS', 'CUSTOMER_SUPPORT', 'FINANCE', 'INVENTORY_MANAGER'];

describe('packaging access', () => {
  const cases: [string, string, string[]][] = [
    ['GET', '/admin/packaging/catalogue', ['OPERATIONS', 'CUSTOMER_SUPPORT', 'FINANCE', 'INVENTORY_MANAGER']],
    ['GET', '/admin/packaging/merchants', ['OPERATIONS', 'CUSTOMER_SUPPORT', 'FINANCE', 'INVENTORY_MANAGER']],
    ['POST', '/admin/packaging/catalogue', ['INVENTORY_MANAGER']],
    ['PATCH', '/admin/packaging/catalogue/item-1', ['INVENTORY_MANAGER']],
    ['PATCH', '/admin/packaging/catalogue/item-1/pricing', ['FINANCE']],
    ['PATCH', '/admin/packaging/catalogue/item-1/pricing/', ['FINANCE']],
    ['PATCH', '/admin/packaging/catalogue/item-1/PRICING', ['FINANCE']],
    ['PATCH', '/admin/Packaging/Catalogue/item-1/pricing', ['FINANCE']],
    ['POST', '/admin/packaging/inventory/receipts', ['INVENTORY_MANAGER']],
    ['PATCH', '/admin/packaging/requests/request-1', ['OPERATIONS']],
    ['POST', '/admin/packaging/anything-else', []],
    ['PATCH', '/admin/merchants/merchant-1/business-type', []],
  ];

  it.each(cases)('%s %s', (method, path, permitted) => {
    for (const role of ALL) {
      expect([role, allowed(staff(role), method, path)]).toEqual([role, permitted.includes(role)]);
    }
    expect(allowed({ role: 'ADMIN' }, method, path)).toBe(true);
  });

  it('gives an inventory manager nothing outside packaging except their own session', () => {
    expect(allowed(staff('INVENTORY_MANAGER'), 'GET', '/admin/me')).toBe(true);
    for (const path of ['/admin/merchants', '/admin/users', '/admin/orders', '/admin/financial', '/admin/staff']) {
      expect(allowed(staff('INVENTORY_MANAGER'), 'GET', path)).toBe(false);
    }
  });

  it('keeps customers and drivers out, and limits who each controller accepts', () => {
    for (const role of ['CUSTOMER', 'DRIVER', 'MERCHANT']) {
      expect(allowed({ role }, 'GET', '/admin/packaging/catalogue')).toBe(false);
    }
    const rolesOf = (target: object) => Reflect.getMetadata(ROLES_KEY, target);
    expect(rolesOf(AdminBusinessTypeController)).toEqual(['ADMIN']);
    expect(rolesOf(AdminPackagingController)).toEqual(['ADMIN', 'STAFF']);
    expect(rolesOf(MerchantPackagingController)).toEqual(['MERCHANT']);
  });
});
