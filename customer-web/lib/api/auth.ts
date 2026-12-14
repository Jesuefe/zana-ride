import { api, setToken } from './client';
import { deviceLabel, rememberSignIn, storeTrustedDevice } from './trustedDevice';

export type ApiUser = {
  id: string;
  publicId?: string;
  phone: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  role: string;
  mustChangePassword?: boolean;
  phoneVerified?: boolean;
  marketingConsent?: boolean;
  waitlistExempt?: boolean;
};

type AuthResponse = { token: string; user: ApiUser };

export type CodeChannel = 'whatsapp' | 'email' | 'sms';
type CodeDelivery = { sent: boolean; channel?: CodeChannel };

export async function register(data: {
  phone: string;
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  confirmedAdult: boolean;
  marketingConsent: boolean;
}) {
  const result = await api.post<AuthResponse & { verification?: CodeDelivery }>('/auth/register', data);
  setToken(result.token);
  return result;
}

// Confirms the code register() automatically sends — separate from
// the older verifyOtp below, which is for a different, unused
// OTP-only signup path and would try to create a duplicate account.
export async function verifyPhone(code: string) {
  return api.post<{ id: string; phoneVerified: boolean }>('/auth/verify-phone', { code });
}

// Sends a new code on WhatsApp (email if WhatsApp can't deliver).
// useEmail goes straight to the address given at signup.
export async function resendVerification(useEmail?: boolean) {
  return api.post<CodeDelivery>('/auth/resend-verification', { email: useEmail });
}

export async function login(identifier: string, password: string, rememberDevice = false) {
  const result = await api.post<AuthResponse & { deviceToken?: string }>('/auth/login', { identifier, password, rememberDevice, deviceLabel: rememberDevice ? deviceLabel() : undefined });
  setToken(result.token);
  rememberSignIn(result, rememberDevice);
  return result;
}

export async function updateProfile(data: { firstName?: string; lastName?: string }) {
  return api.patch<ApiUser>('/users/me', data);
}

export async function fetchMe() {
  return api.get<ApiUser & { wallet: { balance: number } }>('/users/me');
}

export async function fetchPrelaunchProfile() {
  return api.get<ApiUser>('/users/me/prelaunch');
}

export async function updatePrelaunchProfile(data: { email: string; marketingConsent: boolean }) {
  return api.patch<ApiUser>('/users/me/prelaunch', data);
}

// ── Forgotten password ──────────────────────────────────────────────────────

export async function lookupPasswordReset(identifier: string) {
  return api.post<{ exists: boolean; emailHint: string | null }>('/auth/password/lookup', { identifier });
}

export async function requestPasswordReset(identifier: string) {
  return api.post<{ sent: boolean; channel: 'email' | 'sms' | null; phoneHint: string | null; emailHint: string | null }>(
    '/auth/password/forgot', { identifier },
  );
}

export async function resetPassword(identifier: string, code: string, password: string) {
  const result = await api.post<AuthResponse>('/auth/password/reset', {
    identifier, code, password,
  });
  if (result?.token) setToken(result.token);
  return result;
}

export async function changePassword(currentPassword: string, newPassword: string) {
  return api.post<{ changed: boolean }>('/auth/password/change', {
    currentPassword, newPassword,
  });
}

// ── Sign in with Google ─────────────────────────────────────────────────────

export type GoogleResult =
  | (AuthResponse & { deviceToken?: string; needsProfile?: undefined })
  | { needsProfile: true; signupToken: string; email: string; firstName: string; lastName: string };

export async function googleSignIn(idToken: string) {
  const result = await api.post<GoogleResult>('/auth/google', { idToken, rememberDevice: true, deviceLabel: deviceLabel() });
  if (!result.needsProfile) { setToken(result.token); rememberSignIn(result, true); }
  return result;
}

export async function googleSendPhoneCode(signupToken: string, phone: string) {
  return api.post<{ sent: boolean; channel?: CodeChannel; phone: string }>('/auth/google/phone', { signupToken, phone });
}

export async function googleComplete(data: { signupToken: string; phone: string; code: string; confirmedAdult: boolean; marketingConsent: boolean }) {
  const result = await api.post<AuthResponse & { deviceToken?: string }>('/auth/google/complete', { ...data, deviceLabel: deviceLabel() });
  setToken(result.token);
  rememberSignIn(result, true);
  return result;
}
