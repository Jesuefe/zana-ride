import { api, setToken } from './client';
import { deviceLabel, rememberSignIn, storeTrustedDevice } from './trustedDevice';

export type ApiUser = {
  id: string;
  phone: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  role: string;
  mustChangePassword?: boolean;
};

type AuthResponse = { token: string; user: ApiUser };

export async function login(identifier: string, password: string, rememberDevice = false) {
  const result = await api.post<AuthResponse & { deviceToken?: string }>('/auth/login', { identifier, password, rememberDevice, deviceLabel: rememberDevice ? deviceLabel() : undefined });
  setToken(result.token);
  rememberSignIn(result, rememberDevice);
  return result;
}

export async function registerDriver(data: {
  phone: string;
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  vehicle: string;
  plate: string;
  serviceType: 'BIKE' | 'ECONOMY' | 'COMFORT';
  confirmedAdult: boolean;
}) {
  const result = await api.post<AuthResponse>('/auth/register-driver', data);
  setToken(result.token);
  return result;
}

// ── Signing in with a code, and password recovery ───────────────────────────

export async function requestLoginCode(phone: string) {
  return api.post<{ sent: boolean }>('/auth/login/request-code', { phone });
}

export async function loginWithCode(phone: string, code: string, rememberDevice = false) {
  const result = await api.post<any>('/auth/login/code', {
    phone, code, rememberDevice, deviceLabel: rememberDevice ? deviceLabel() : undefined,
  });
  if (result?.token) setToken(result.token);
  if (result?.deviceToken) storeTrustedDevice(phone, result.deviceToken);
  return result;
}

export async function lookupPasswordReset(identifier: string) {
  return api.post<{ exists: boolean; emailHint: string | null }>('/auth/password/lookup', { identifier });
}

export async function requestPasswordReset(identifier: string) {
  return api.post<{ sent: boolean; channel: 'email' | 'sms' | null; phoneHint: string | null; emailHint: string | null }>(
    '/auth/password/forgot', { identifier },
  );
}

export async function resetPassword(identifier: string, code: string, password: string) {
  const result = await api.post<any>('/auth/password/reset', { identifier, code, password });
  if (result?.token) setToken(result.token);
  return result;
}
