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
    const heldRoles: string[] = Array.isArray(user.accessRoles) && user.accessRoles.length ? user.accessRoles : [user.accessRole || 'OPERATIONS'];

    const readOnly = method === 'GET';
    const commonReads = ['/admin/me', '/admin/search', '/admin/users', '/admin/users/'];
    const operationReads = ['/admin/operations/live', '/admin/delivery-kpis', '/admin/trips', '/admin/deliveries', '/admin/orders', '/admin/orders/'];
    const marketReads = ['/admin/markets', '/admin/markets/', '/admin/agents', '/admin/agents/'];
    const peopleReads = ['/admin/users', '/admin/users/', '/admin/merchants', '/admin/merchants/', '/admin/orders', '/admin/orders/', '/admin/deliveries', '/admin/trips'];
    const supportReads = ['/admin/support/tickets', '/admin/support/tickets/'];
    // The staff menu shows the Merchants page to these roles. Invite codes,
    // sales leads and the media library stay with admins.
    const merchantReads = ['/admin/merchants', '/admin/merchants/'];
    // Dispatchers hand deliveries and rides to drivers; nothing else about them.
    const dispatchRoutes = [
      /^\/admin\/deliveries\/unassigned$/, /^\/admin\/deliveries\/[^/]+\/candidates$/,
      /^\/admin\/ride-dispatch\/overview$/, /^\/admin\/ride-dispatch\/requests\/[^/]+\/candidates$/,
    ];
    const dispatchWrites = [/^\/admin\/deliveries\/[^/]+\/assign$/, /^\/admin\/ride-dispatch\/requests\/[^/]+\/assign$/];
    // Support works the chat inbox, the CRM and the customer summary. The CRM
    // service applies its own agent / supervisor / manager rules on top.
    const supportDesk = ['/admin/support/chats', '/admin/support/crm', '/admin/customers'];

    // Whole path segments only, so '/admin/me' does not also admit
    // '/admin/merchants'. A prefix ending in '/' admits what is under it.
    const matches = (prefixes: string[]) =>
      prefixes.some(p => path === p || path.startsWith(p.endsWith('/') ? p : `${p}/`));

    // Team requests are open to every staff type; the service decides who sees and does what.
    if (matches(['/admin/team-requests'])) return true;
    // Every staff member reports their own time on the job and reads their own figures.
    if (/^\/admin\/performance\/(heartbeat|session-end|notice|my|my\/disputes)$/.test(path)) return true;
    // Deletion requests: support files and watches, operations works them. The service enforces who may do what.
    if (matches(['/admin/deletion-requests'])) return true;
    // Cancellation tracking and driver holds: the service lets support view and only operations or admins act.
    if (matches(['/admin/cancellations'])) return true;

    // A person may hold several sections (for example driver operations plus support): any one of them may allow the call.
    const allowedFor = (accessRole: string): boolean => {
      if (accessRole === 'OPERATIONS') {
        return (readOnly && (matches(commonReads) || matches(merchantReads) || matches(operationReads) || matches(marketReads) || dispatchRoutes.some(r => r.test(path)))) ||
          (method === 'POST' && dispatchWrites.some(r => r.test(path))) ||
          // Narrow repairs with a written reason; each is audited by the service.
          (method === 'POST' && /^\/admin\/ops-fixes\/(orders|deliveries)\/[^/]+\/(status|cancel|reassign)$/.test(path)) ||
          (!readOnly && matches(['/admin/notifications']));
      }

      if (accessRole === 'DRIVER_OPERATIONS') {
        const driverWriteRoutes = [
          /^\/admin\/drivers\/[^/]+\/(profile|review)$/,
          /^\/admin\/drivers\/[^/]+\/vehicles\/[^/]+(\/status)?$/,
          /^\/admin\/drivers\/documents\/[^/]+\/(verify|metadata)$/,
          /^\/admin\/drivers\/[^/]+\/(approve|reject|suspend)$/,
        ];
        // Helping a driver sign up is part of the job; merchants are not.
        const onboarding = (method === 'POST' && (path === '/admin/onboarding/driver' || /^\/admin\/onboarding\/driver\/[^/]+\/documents$/.test(path) || /^\/admin\/onboarding\/[^/]+\/resend-credentials$/.test(path))) ||
          (readOnly && /^\/admin\/onboarding\/(pending\/driver|driver\/[^/]+)$/.test(path));
        return (readOnly && (matches(commonReads) || matches(merchantReads) || matches(operationReads) || matches(['/admin/drivers', '/admin/drivers/']))) ||
          onboarding ||
          (method === 'PATCH' && driverWriteRoutes.some(route => route.test(path)));
      }

      if (accessRole === 'MARKET_OPERATIONS') {
        return (readOnly && (matches(commonReads) || matches(merchantReads) || matches(operationReads) || matches(marketReads))) ||
          (!readOnly && matches(['/admin/agents/']));
      }

      if (accessRole === 'MERCHANT_OPERATIONS') {
        const merchantWrites = [
          /^\/admin\/merchants\/[^/]+\/(approve|suspend|reject)$/,
          /^\/admin\/merchants\/[^/]+\/location\/(verify|unverify)$/,
          /^\/admin\/products\/[^/]+\/review$/,
          /^\/admin\/merchant-leads\/[^/]+$/,
          /^\/admin\/packaging\/(requests\/[^/]+\/(approve|reject|fulfil|recall)|merchants\/[^/]+\/(capacity|type)|dispatch)$/,
        ];
        const reads = ['/admin/products', '/admin/packaging', '/admin/merchant-leads', '/admin/merchants'];
        return (readOnly && (matches(commonReads) || matches(operationReads) || matches(reads))) ||
          (readOnly && /^\/admin\/onboarding\/(pending\/merchant|merchant\/[^/]+(\/file\/[a-z]+)?)$/.test(path)) ||
          (method === 'POST' && /^\/admin\/onboarding\/merchant\/[^/]+\/documents$/.test(path)) ||
          (method === 'POST' && (path === '/admin/onboarding/merchant' || /^\/admin\/onboarding\/[^/]+\/resend-credentials$/.test(path))) ||
          ((method === 'PATCH' || method === 'POST') && merchantWrites.some(r => r.test(path)));
      }

      if (accessRole === 'CUSTOMER_SUPPORT') {
        return (readOnly && (matches(commonReads) || matches(peopleReads) || matches(supportReads))) ||
          (matches(supportDesk) && (readOnly || path.startsWith('/admin/support/'))) ||
          ((!readOnly) && (matches(['/admin/notifications']) || matches(['/admin/support/tickets', '/admin/support/tickets/'])));
      }

      if (accessRole === 'FINANCE') {
        const financeReads = ['/admin/me', '/admin/financial', '/admin/expenses', '/admin/staff', '/admin/payroll', '/admin/salary-payments', '/admin/contractor-invoices', '/admin/statutory-remittances', '/admin/impact-funds', '/admin/commissions', '/admin/accounting/ledger', '/admin/settlements', '/admin/audit'];
        return (readOnly && matches(financeReads)) || (method === 'POST' && path === '/admin/impact-funds/disbursements');
      }

      return false;
    };
    return heldRoles.some(allowedFor);
  }
}
