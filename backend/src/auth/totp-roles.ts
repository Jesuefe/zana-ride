// Accounts that must sign in with password AND an authenticator-app code. Staff can reach money,
// identity documents and the audit log, so they get the same second step as admins.
export const TOTP_ROLES: string[] = ['ADMIN', 'STAFF'];

type TotpUser = { adminTotpEnabled: boolean; adminTotpEnabledAt: Date | null };

/** True when this session token proves the second step was done after the authenticator was (re)enabled. */
export function totpSessionValid(payload: { adminTotpVerifiedAt?: unknown }, user: TotpUser): boolean {
  return Boolean(
    user.adminTotpEnabled && user.adminTotpEnabledAt &&
    typeof payload.adminTotpVerifiedAt === 'number' &&
    payload.adminTotpVerifiedAt >= user.adminTotpEnabledAt.getTime(),
  );
}
