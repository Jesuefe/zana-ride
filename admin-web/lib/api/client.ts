const API = 'https://zana.ajumalink.com/api/v1';
const KEY = 'zana_admin_token';

export const getToken = () => typeof window !== 'undefined' ? localStorage.getItem(KEY) : null;
export const setToken = (t: string) => localStorage.setItem(KEY, t);
export const clearToken = () => localStorage.removeItem(KEY);

export class ApiError extends Error { constructor(public message: string, public status: number) { super(message); } }

async function req<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(options.headers as any) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API}${path}`, { ...options, headers });
  const raw = res.status === 204 ? '' : await res.text();
  let payload: any = null;
  if (raw.trim()) {
    try { payload = JSON.parse(raw); }
    catch { throw new ApiError(`Invalid JSON response from ${path} (HTTP ${res.status})`, res.status); }
  }
  if (!res.ok) {
    // A database reset or revoked session makes the cached admin JWT invalid.
    // Do not leave the dashboard rendering with endless 401 placeholders.
    const needsPasswordChange = res.status === 401 && payload?.message === 'PASSWORD_CHANGE_REQUIRED';
    if (needsPasswordChange && typeof window !== 'undefined') {
      // Valid session, but the account must set its own password first.
      if (window.location.pathname !== '/change-password') window.location.replace('/change-password');
    } else if (res.status === 401 && typeof window !== 'undefined') {
      clearToken();
      if (window.location.pathname !== '/login') window.location.replace('/login');
    }
    const msg = payload?.message ?? res.statusText ?? 'Request failed';
    throw new ApiError(Array.isArray(msg) ? msg.join(', ') : String(msg), res.status);
  }
  if (!raw.trim() || res.status === 204) return null as T;
  return payload as T;
}

// Private files (ID documents) are only readable with the admin's token, so they are fetched as a blob.
export async function fetchBlobUrl(path: string): Promise<string> {
  const token = getToken();
  const res = await fetch(`${API}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) throw new ApiError(res.status === 502 ? 'File storage is not available' : 'Could not open the file', res.status);
  return URL.createObjectURL(await res.blob());
}

export const api = {
  get: <T>(path: string) => req<T>(path, { method: 'GET' }),
  post: <T>(path: string, body?: unknown) => req<T>(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined }),
  put: <T>(path: string, body?: unknown) => req<T>(path, { method: 'PUT', body: body ? JSON.stringify(body) : undefined }),
  delete: <T>(path: string) => req<T>(path, { method: 'DELETE' }),
  patch: <T>(path: string, body?: unknown) => req<T>(path, { method: 'PATCH', body: body ? JSON.stringify(body) : undefined }),
};

// ── Password recovery ───────────────────────────────────────────────────────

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

// ── Password change (required on first login) ───────────────────────────────

export async function changePassword(currentPassword: string, newPassword: string) {
  return api.post<{ changed: boolean }>('/auth/password/change', { currentPassword, newPassword });
}
