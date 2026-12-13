'use client';
import { useEffect, useState } from 'react';
import { forgetTrustedDevice, rememberedPhone, tryRememberedLogin } from '../lib/api/trustedDevice';

/** One-tap sign-in on a device that was remembered, shown above the form. */
export default function RememberedSignIn({ onSignedIn }: { onSignedIn: (result: any) => void }) {
  const [phone, setPhone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { setPhone(rememberedPhone()); }, []);
  if (!phone && !error) return null;

  const signIn = async () => {
    setBusy(true); setError('');
    const result = await tryRememberedLogin<any>();
    if (result) { onSignedIn(result); return; }
    setBusy(false);
    setPhone(rememberedPhone());
    setError('Could not sign you in. Use your password instead.');
  };

  return (
    <div className="mt-4">
      {phone && (
        <>
          <button type="button" onClick={signIn} disabled={busy}
            className="w-full rounded-xl border border-zana-primary px-4 py-3 text-sm font-bold text-zana-primary disabled:opacity-40">
            {busy ? 'Signing in…' : `Continue as ${phone}`}
          </button>
          <button type="button" onClick={() => { forgetTrustedDevice(); setPhone(null); setError(''); }}
            className="mt-1 w-full text-xs text-gray-500 py-1">
            Not you? Forget this device
          </button>
        </>
      )}
      {error && <p className="text-xs text-red-600 mt-1">{error}</p>}
    </div>
  );
}
