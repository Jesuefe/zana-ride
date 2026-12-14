'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { api, getToken } from '../lib/api/client';
import { fetchPrelaunchProfile } from '../lib/api/auth';
import { useLang } from '../lib/LangContext';

const PUBLIC_PATHS = [
  '/login', '/signup', '/verify',
  '/forgot-password', '/share', '/waitlist',
];

// Customer services stay unavailable until the public launch. Set this to
// 'false' in the Cloudflare Pages build environment to reopen the app.
const PRELAUNCH_MODE = process.env.NEXT_PUBLIC_PRELAUNCH_MODE !== 'false';

// Email is required on every Zana account: receipts, sign-in codes and
// safety alerts go by email only (no SMS). Older accounts without one are
// asked for it once, before they can carry on.
function EmailRequired({ onDone }: { onDone: () => void }) {
  const { t } = useLang();
  const [email, setEmail] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());

  const save = async () => {
    setSaving(true); setError('');
    try {
      await api.patch('/users/me', { email: email.trim().toLowerCase() });
      try { window.sessionStorage.setItem('zana_email_ok', '1'); } catch {}
      onDone();
    } catch (e: any) {
      setError(e?.message || t('Could not reach the server.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-end justify-center bg-black/50 sm:items-center">
      <div className="w-full max-w-md rounded-t-3xl bg-white p-6 sm:rounded-3xl">
        <h2 className="text-xl font-black text-gray-900">{t('Add your email to continue')}</h2>
        <p className="mt-1.5 text-sm text-gray-500">{t('Zana sends your receipts, sign-in codes and safety alerts by email.')}</p>
        <label className="mt-5 block">
          <span className="text-xs font-semibold text-gray-600">Email</span>
          <input
            type="email"
            inputMode="email"
            autoComplete="email"
            autoFocus
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && valid && !saving && save()}
            placeholder="you@example.com"
            className="mt-1 w-full rounded-xl border border-gray-200 px-4 py-3 text-base focus:border-zana-primary focus:outline-none"
          />
        </label>
        {error && <p role="alert" className="mt-2 text-xs text-red-600">{error}</p>}
        <button
          disabled={!valid || saving}
          onClick={save}
          className="mt-5 w-full rounded-xl bg-zana-primary py-3 font-bold text-white disabled:opacity-40"
        >
          {saving ? '…' : t('Save email')}
        </button>
      </div>
    </div>
  );
}

export default function AuthGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [checked, setChecked] = useState(false);
  const [needsEmail, setNeedsEmail] = useState(false);
  const isPublic = PUBLIC_PATHS.includes(pathname);
  const isWaitlist = pathname === '/waitlist';

  useEffect(() => {
    if (isWaitlist) {
      if (!getToken()) { router.replace('/signup'); return; }
      setChecked(true);
      return;
    }
    if (isPublic) {
      // Already signed in: the back button must never land on a sign-in screen.
      if (getToken() && ['/login', '/signup', '/forgot-password'].includes(pathname)) { router.replace('/'); return; }
      setChecked(true);
      return;
    }
    if (!getToken()) {
      router.replace(PRELAUNCH_MODE ? '/signup' : '/login');
      return;
    }
    const proceed = () => {
      setChecked(true);
      let ok = false;
      try { ok = window.sessionStorage.getItem('zana_email_ok') === '1'; } catch {}
      if (ok) return;
      api.get<{ email: string | null }>('/users/me')
        .then((me) => {
          if (me?.email) { try { window.sessionStorage.setItem('zana_email_ok', '1'); } catch {} }
          else setNeedsEmail(true);
        })
        .catch(() => undefined);
    };
    if (PRELAUNCH_MODE) {
      // Accounts an admin has exempted use the app during pre-launch; everyone else waits.
      // The answer is remembered for the session so pressing Back never re-runs the check, and a
      // network hiccup never throws a signed-in person out to the waitlist.
      let known = false;
      try { known = window.sessionStorage.getItem('zana_exempt') === '1'; } catch {}
      if (known) { proceed(); return; }
      fetchPrelaunchProfile()
        .then((p) => {
          if (p?.waitlistExempt === true) { try { window.sessionStorage.setItem('zana_exempt', '1'); } catch {} proceed(); }
          else router.replace('/waitlist');
        })
        .catch((e: any) => { if (e?.status === 401 || e?.status === 403) router.replace('/waitlist'); else proceed(); });
      return;
    }
    setChecked(true);
    let ok = false;
    try { ok = window.sessionStorage.getItem('zana_email_ok') === '1'; } catch {}
    if (ok) return;
    api.get<{ email: string | null }>('/users/me')
      .then((me) => {
        if (me?.email) { try { window.sessionStorage.setItem('zana_email_ok', '1'); } catch {} }
        else setNeedsEmail(true);
      })
      .catch(() => undefined);
  }, [isPublic, isWaitlist, router, pathname]);

  if (!checked) return null;
  return (
    <>
      {children}
      {needsEmail && !isPublic && <EmailRequired onDone={() => setNeedsEmail(false)} />}
    </>
  );
}
