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

export async function requestOtp(phone: string) {
  return api.post<{ sent: boolean }>('/auth/request-otp', { phone });
}

export async function verifyOtp(phone: string, code: string) {
  const result = await api.post<AuthResponse>('/auth/verify-otp', { phone, code });
  setToken(result.token);
  return result;
}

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

// ── Signing in with a code ──────────────────────────────────────────────────

export async function requestLoginCode(phone: string, useEmail = false) {
  return api.post<{ sent: boolean }>('/auth/login/request-code', { phone, email: useEmail });
}

export async function loginWithCode(phone: string, code: string, rememberDevice = false) {
  const result = await api.post<AuthResponse & { deviceToken?: string }>('/auth/login/code', {
    phone, code, rememberDevice, deviceLabel: rememberDevice ? deviceLabel() : undefined,
  });
  if (result?.token) setToken(result.token);
  if (result?.deviceToken) storeTrustedDevice(phone, result.deviceToken);
  return result;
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
