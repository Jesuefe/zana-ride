import { CanActivate, ExecutionContext, Injectable, SetMetadata, UnauthorizedException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Reflector } from '@nestjs/core';

export class JwtAuthGuard extends AuthGuard('jwt') {
  handleRequest(err: any, user: any, info: any, context: ExecutionContext, status?: any) {
    if (err || !user) return super.handleRequest(err, user, info, context, status);
    const request = context.switchToHttp().getRequest();
    const path = String(request.originalUrl || request.url || '').split('?')[0];
    const isPasswordChange = request.method === 'POST' && path.endsWith('/auth/password/change');
    if (user.mustChangePassword && !isPasswordChange) {
      throw new UnauthorizedException('PASSWORD_CHANGE_REQUIRED');
    }
    return user;
  }
}

export const ROLES_KEY = 'roles';
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredRoles) return true;

    const request = context.switchToHttp().getRequest();
    const user = request.user;
    if (!requiredRoles.includes(user?.role)) return false;

    // ADMIN remains unrestricted by this staff matrix. STAFF access is
    // centrally narrowed by the staff member's accessRole so a frontend
    // button can never become an authorization boundary by itself.
    if (user?.role !== 'STAFF' || !request.path.includes('/admin')) return true;

    const path = request.path.replace(/^\/api\/v1/, '');
    const method = request.method;
    const accessRole = user.accessRole || 'OPERATIONS';

    const readOnly = method === 'GET';
    const commonReads = ['/admin/me', '/admin/search', '/admin/users', '/admin/users/'];
    const operationReads = ['/admin/operations/live', '/admin/delivery-kpis', '/admin/trips', '/admin/deliveries', '/admin/orders', '/admin/orders/'];
    const marketReads = ['/admin/markets', '/admin/markets/', '/admin/agents', '/admin/agents/'];
    const peopleReads = ['/admin/users', '/admin/users/', '/admin/merchants', '/admin/merchants/', '/admin/orders', '/admin/orders/', '/admin/deliveries', '/admin/trips'];
    const supportReads = ['/admin/support/tickets', '/admin/support/tickets/'];

    const matches = (prefixes: string[]) => prefixes.some(p => path === p || path.startsWith(p));

    // Packaging has its own matrix, and anything not listed is refused.
    // ADMIN (all of it) never reaches this point.
    // Lower-cased first: Express matches routes regardless of case, so
    // ".../PRICING" must be judged as the pricing route it reaches.
    const lower = path.toLowerCase();
    if (lower === '/admin/packaging' || lower.startsWith('/admin/packaging/')) {
      const viewers = ['OPERATIONS', 'INVENTORY_MANAGER', 'FINANCE', 'CUSTOMER_SUPPORT'];
      if (readOnly) return viewers.includes(accessRole);
      if (/^\/admin\/packaging\/catalogue\/[^/]+\/pricing\/?$/.test(lower)) return accessRole === 'FINANCE';
      if (/^\/admin\/packaging\/(catalogue|inventory)(\/|$)/.test(lower)) return accessRole === 'INVENTORY_MANAGER';
      if (/^\/admin\/packaging\/requests(\/|$)/.test(lower)) return accessRole === 'OPERATIONS';
      if (/^\/admin\/packaging\/lines\/[^/]+\/refund\/?$/.test(lower)) return accessRole === 'FINANCE';
      return false;
    }

    if (accessRole === 'INVENTORY_MANAGER') return readOnly && path === '/admin/me';

    if (accessRole === 'OPERATIONS') {
      return (readOnly && (matches(commonReads) || matches(operationReads) || matches(marketReads))) ||
        (!readOnly && matches(['/admin/notifications']));
    }

    if (accessRole === 'DRIVER_OPERATIONS') {
      const driverWriteRoutes = [
        /^\/admin\/drivers\/[^/]+\/(profile|review)$/,
        /^\/admin\/drivers\/[^/]+\/vehicles\/[^/]+(\/status)?$/,
        /^\/admin\/drivers\/documents\/[^/]+\/(verify|metadata)$/,
      ];
      return (readOnly && (matches(commonReads) || matches(operationReads) || matches(['/admin/drivers', '/admin/drivers/']))) ||
        (method === 'PATCH' && driverWriteRoutes.some(route => route.test(path)));
    }

    if (accessRole === 'MARKET_OPERATIONS') {
      return (readOnly && (matches(commonReads) || matches(operationReads) || matches(marketReads))) ||
        (!readOnly && matches(['/admin/agents/']));
    }

    if (accessRole === 'CUSTOMER_SUPPORT') {
      return (readOnly && (matches(commonReads) || matches(peopleReads) || matches(supportReads))) ||
        ((!readOnly) && (matches(['/admin/notifications']) || matches(['/admin/support/tickets', '/admin/support/tickets/'])));
    }

    if (accessRole === 'FINANCE') {
      const financeReads = ['/admin/me', '/admin/financial', '/admin/expenses', '/admin/staff', '/admin/payroll', '/admin/salary-payments', '/admin/contractor-invoices', '/admin/statutory-remittances', '/admin/impact-funds', '/admin/commissions', '/admin/accounting/ledger', '/admin/settlements', '/admin/audit'];
      return (readOnly && matches(financeReads)) || (method === 'POST' && path === '/admin/impact-funds/disbursements');
    }

    return false;
  }
}