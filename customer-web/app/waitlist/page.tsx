'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { fetchPrelaunchProfile, ApiUser, updatePrelaunchProfile } from '../../lib/api/auth';
import { clearToken } from '../../lib/api/client';
import { forgetTrustedDevice } from '../../lib/api/trustedDevice';

export default function WaitlistWelcomePage() {
  const router = useRouter();
  const [user, setUser] = useState<ApiUser | null>(null);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetchPrelaunchProfile().then(profile => {
      if (profile.phoneVerified === false) {
        router.replace(`/verify?phone=${encodeURIComponent(profile.phone)}&email=${encodeURIComponent(profile.email || '')}`);
        return;
      }
      if (profile.waitlistExempt) { router.replace('/'); return; }
      setUser(profile); setEmail(profile.email || ''); setConsent(profile.marketingConsent === true);
    }).catch(() => {
      forgetTrustedDevice(); clearToken();
      router.replace('/signup');
    });
  }, [router]);

  const pid = user?.publicId ? (user.publicId.startsWith('ZANA-') ? user.publicId : `ZANA-${user.publicId}`).toUpperCase() : user?.id ? `ZANA-${user.id.toUpperCase()}` : '';
  const savePrelaunchDetails = async () => {
    if (!email.trim() || !consent || saving) return;
    setSaving(true); setError('');
    try {
      const updated = await updatePrelaunchProfile({ email: email.trim().toLowerCase(), marketingConsent: true });
      setUser(current => current ? { ...current, ...updated, email: email.trim().toLowerCase(), marketingConsent: true } : current);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save your details.'); }
    finally { setSaving(false); }
  };

  const copyPid = async () => {
    if (pid && navigator.clipboard) {
      try { await navigator.clipboard.writeText(pid); setError('Zana ID copied.'); }
      catch { setError('Your Zana ID is shown above.'); }
    }
  };

  if (!user) return <main className="min-h-screen flex items-center justify-center p-6"><p className="text-sm text-gray-500">Loading your Zana account…</p></main>;

  if (!user.email || !user.marketingConsent) return (
    <main className="min-h-screen bg-[#f6f8f7] px-5 py-10 flex items-center justify-center">
      <section className="w-full max-w-md rounded-[2rem] bg-white p-7 shadow-xl shadow-black/5">
        <img src="/zana-mark.svg" alt="Zana" className="h-10 w-10" />
        <p className="mt-8 text-xs font-bold tracking-[0.18em] text-[#00a082]">ONE LAST STEP</p>
        <h1 className="mt-2 text-3xl font-black text-gray-950">Complete your pre-launch registration.</h1>
        <p className="mt-3 text-sm leading-6 text-gray-600">Add your email and confirm where we can send Zana launch updates. Your existing Zana account and phone number stay the same.</p>
        <label className="mt-6 block text-xs font-semibold text-gray-600">Email address
          <input type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" placeholder="you@example.com" className="mt-2 w-full rounded-xl border border-gray-200 px-4 py-3 text-sm" />
        </label>
        <label className="mt-4 flex items-start gap-2.5 text-xs leading-5 text-gray-600">
          <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} className="mt-1 h-4 w-4 accent-[#00a082]" />
          <span>I agree to receive Zana pre-launch, early-access and launch updates by email and phone (SMS or WhatsApp). I can opt out at any time.</span>
        </label>
        {error && <p role="alert" className="mt-3 text-xs text-red-600">{error}</p>}
        <button onClick={savePrelaunchDetails} disabled={!/^\S+@\S+\.\S+$/.test(email.trim()) || !consent || saving} className="mt-6 w-full rounded-xl bg-[#00a082] py-3 text-sm font-bold text-white disabled:opacity-40">{saving ? 'Saving…' : 'Join the waitlist'}</button>
        <button onClick={() => { forgetTrustedDevice(); clearToken(); router.replace('/login'); }} className="mt-3 w-full rounded-xl border border-gray-200 py-3 text-sm font-semibold text-gray-700">Sign out</button>
      </section>
    </main>
  );

  return (
    <main className="min-h-screen bg-[#f6f8f7] px-5 py-10 flex items-center justify-center">
      <section className="w-full max-w-md rounded-[2rem] bg-white p-7 shadow-xl shadow-black/5">
        <div className="flex items-center justify-between">
          <img src="/zana-mark.svg" alt="Zana" className="h-10 w-10" />
          <span className="rounded-full bg-[#e7f5ef] px-3 py-1.5 text-[10px] font-bold tracking-[0.16em] text-[#008d70]">PRE-LAUNCH</span>
        </div>
        <div className="mt-8 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#00a082] text-2xl font-bold text-white">✓</div>
        <p className="mt-6 text-xs font-bold tracking-[0.18em] text-[#00a082]">WELCOME TO ZANA</p>
        <h1 className="mt-2 text-3xl font-black leading-tight text-gray-950">You’re on the waitlist{user.firstName ? `, ${user.firstName}` : ''}.</h1>
        <p className="mt-3 text-sm leading-6 text-gray-600">Your Zana account is ready. We’ll let you know when rides, deliveries and the rest of Zana open for launch.</p>
        <div className="mt-7 rounded-2xl border border-gray-100 bg-gray-50 p-4">
          <p className="text-[10px] font-bold tracking-[0.16em] text-gray-500">YOUR ZANA ID</p>
          <div className="mt-2 flex items-center justify-between gap-3">
            <strong className="text-lg tracking-wide text-gray-950">{pid}</strong>
            <button onClick={copyPid} className="rounded-xl bg-white px-3 py-2 text-xs font-bold text-[#008d70] shadow-sm">Copy</button>
          </div>
          <div className="mt-4 border-t border-gray-200 pt-3 text-xs leading-6 text-gray-600">
            <p><strong className="text-gray-800">Email:</strong> {user.email || 'Not added'}</p>
            <p><strong className="text-gray-800">Phone:</strong> {user.phone}</p>
          </div>
        </div>
        <div className="mt-5 rounded-2xl bg-[#fff8e7] p-4 text-xs leading-5 text-gray-700">We’ll use the email address and phone number on your Zana account for the launch updates you agreed to receive. To stop launch updates, contact support@zanaride.rw.</div>
        {error && <p role="status" className="mt-3 text-xs text-[#008d70]">{error}</p>}
        <button onClick={() => { forgetTrustedDevice(); clearToken(); router.replace('/login'); }} className="mt-6 w-full rounded-xl border border-gray-200 py-3 text-sm font-semibold text-gray-700">Sign out</button>
        <p className="mt-4 text-center text-[11px] text-gray-400">Move Kigali. Your everyday, connected.</p>
      </section>
    </main>
  );
}
