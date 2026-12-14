'use client';

import { useEffect, useRef, useState } from 'react';
import { googleSignIn, googleSendPhoneCode, googleComplete } from '../lib/api/auth';
import { ApiError } from '../lib/api/client';

declare global { interface Window { google?: any } }

const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;

// "Continue with Google". New people are asked for their phone number and must verify it with a
// code before the account exists. Hidden until a Google client ID is configured, and inside the
// Android app shell (Google blocks its sign-in page in embedded browsers).
export default function GoogleSignIn({ onSignedIn }: { onSignedIn: (result: any) => void }) {
  const holder = useRef<HTMLDivElement>(null);
  const done = useRef(onSignedIn);
  done.current = onSignedIn;
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [profile, setProfile] = useState<{ signupToken: string; email: string; firstName: string } | null>(null);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [adult, setAdult] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [busy, setBusy] = useState(false);

  const native = typeof window !== 'undefined' && !!(window as any).Capacitor?.isNativePlatform?.();

  useEffect(() => {
    if (!CLIENT_ID || native) return;
    const init = () => {
      if (!window.google?.accounts?.id || !holder.current) return;
      window.google.accounts.id.initialize({
        client_id: CLIENT_ID,
        callback: async (resp: { credential: string }) => {
          setError('');
          try {
            const r = await googleSignIn(resp.credential);
            if (r.needsProfile) setProfile({ signupToken: r.signupToken, email: r.email, firstName: r.firstName });
            else done.current(r);
          } catch (e) { setError(e instanceof ApiError ? e.message.replace(/_/g, ' ').toLowerCase() : 'Google sign-in failed.'); }
        },
      });
      window.google.accounts.id.renderButton(holder.current, { theme: 'outline', size: 'large', text: 'continue_with', shape: 'pill', width: 300 });
      setReady(true);
    };
    if (window.google?.accounts?.id) { init(); return; }
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.defer = true; s.onload = init;
    document.head.appendChild(s);
  }, [native]);

  if (!CLIENT_ID || native) return null;

  const sendCode = async () => {
    if (!profile) return;
    setBusy(true); setError('');
    try { await googleSendPhoneCode(profile.signupToken, phone); setCodeSent(true); }
    catch (e) { setError(e instanceof ApiError ? e.message.replace(/_/g, ' ').toLowerCase() : 'Could not send the code.'); }
    setBusy(false);
  };
  const finish = async () => {
    if (!profile) return;
    setBusy(true); setError('');
    try { done.current(await googleComplete({ signupToken: profile.signupToken, phone, code, confirmedAdult: adult, marketingConsent: marketing })); }
    catch (e) { setError(e instanceof ApiError ? e.message.replace(/_/g, ' ').toLowerCase() : 'Could not finish sign-up.'); }
    setBusy(false);
  };

  return (
    <>
      <div className="mt-5 flex flex-col items-center gap-2">
        <div className="flex w-full items-center gap-3 text-[11px] text-gray-400"><span className="h-px flex-1 bg-gray-200" />or<span className="h-px flex-1 bg-gray-200" /></div>
        <div ref={holder} className={ready ? '' : 'h-10'} />
        {error && !profile && <p role="alert" className="text-xs text-red-600">{error}</p>}
      </div>

      {profile && (
        <div className="fixed inset-0 z-[130] flex items-end justify-center bg-black/50 sm:items-center">
          <div className="w-full max-w-md rounded-t-3xl bg-white p-6 sm:rounded-3xl">
            <h2 className="text-xl font-black text-gray-900">Almost there{profile.firstName ? `, ${profile.firstName}` : ''}</h2>
            <p className="mt-1 text-sm text-gray-500">{profile.email}. Add your phone number. We’ll send a code to confirm it’s yours.</p>
            <label className="mt-4 block text-xs font-semibold text-gray-600">Phone number
              <input value={phone} onChange={e => { setPhone(e.target.value); setCodeSent(false); }} inputMode="tel" autoComplete="tel" placeholder="07XX XXX XXX or +country code"
                className="mt-1 w-full rounded-xl border border-gray-200 px-4 py-3 text-base focus:border-zana-primary focus:outline-none" />
            </label>
            {codeSent && (
              <label className="mt-3 block text-xs font-semibold text-gray-600">Verification code
                <input value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="6-digit code"
                  className="mt-1 w-full rounded-xl border border-gray-200 px-4 py-3 text-base tracking-widest focus:border-zana-primary focus:outline-none" />
              </label>
            )}
            <label className="mt-3 flex items-start gap-2 text-xs text-gray-600"><input type="checkbox" checked={adult} onChange={e => setAdult(e.target.checked)} className="mt-0.5" /> I confirm I am 18 or older.</label>
            <label className="mt-2 flex items-start gap-2 text-xs text-gray-600"><input type="checkbox" checked={marketing} onChange={e => setMarketing(e.target.checked)} className="mt-0.5" /> Send me offers and news (optional).</label>
            {error && <p role="alert" className="mt-2 text-xs text-red-600">{error}</p>}
            {!codeSent ? (
              <button onClick={sendCode} disabled={busy || phone.replace(/\D/g, '').length < 9} className="mt-4 w-full rounded-xl bg-zana-primary py-3 font-bold text-white disabled:opacity-40">{busy ? '…' : 'Send code'}</button>
            ) : (
              <>
                <button onClick={finish} disabled={busy || code.length < 6 || !adult} className="mt-4 w-full rounded-xl bg-zana-primary py-3 font-bold text-white disabled:opacity-40">{busy ? '…' : 'Verify and continue'}</button>
                <button onClick={sendCode} disabled={busy} className="mt-1 w-full py-2 text-xs text-gray-500">Send the code again</button>
              </>
            )}
            <button onClick={() => { setProfile(null); setCodeSent(false); setCode(''); setError(''); }} className="mt-1 w-full py-2 text-xs text-gray-400">Cancel</button>
          </div>
        </div>
      )}
    </>
  );
}
