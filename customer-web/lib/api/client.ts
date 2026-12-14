const API_BASE_URL = 'https://zana.ajumalink.com/api/v1';
const TOKEN_KEY = 'zana_web_token';

export function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string) {
  window.localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  window.localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

// Only a rejected session token (not a business error such as a wrong password or code) means the
// person is signed out. Before signing out, a remembered device quietly signs back in once.
const SESSION_ERRORS = ['Unauthorized', 'ACCOUNT_NOT_ACTIVE'];
let silentLogin: Promise<boolean> | null = null;
async function trySilentRelogin(): Promise<boolean> {
  if (!silentLogin) {
    silentLogin = import('./trustedDevice')
      .then(m => m.tryRememberedLogin())
      .then(r => !!r)
      .catch(() => false)
      .finally(() => { setTimeout(() => { silentLogin = null; }, 3000); });
  }
  return silentLogin;
}

async function request<T>(path: string, options: RequestInit = {}, retried = false): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE_URL}${path}`, { ...options, headers });

  if (!res.ok) {
    if (res.status === 401 && typeof window !== 'undefined' && !path.startsWith('/auth/')) {
      let msg = '';
      try { msg = String((await res.clone().json())?.message ?? ''); } catch { /* not JSON */ }
      if (SESSION_ERRORS.includes(msg)) {
        if (!retried && await trySilentRelogin()) return request<T>(path, options, true);
        clearToken();
        if (!window.location.pathname.startsWith('/login')) window.location.replace('/login');
      }
    }
    let message = res.statusText;
    try {
      const body = await res.json();
      message = body.message ?? message;
    } catch {
      // not JSON
    }
    throw new ApiError(Array.isArray(message) ? message.join(', ') : message, res.status);
  }

  if (res.status === 204) return undefined as T;
  return res.json();
}

export const api = {
  get: <T>(path: string) => request<T>(path, { method: 'GET' }),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined }),
  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'PATCH', body: body ? JSON.stringify(body) : undefined }),
  delete: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
};
