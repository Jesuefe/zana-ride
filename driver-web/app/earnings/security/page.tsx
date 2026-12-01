'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldCheck, ShieldAlert, Lock, Clock, Loader2 } from 'lucide-react';
import { api } from '../../../lib/api/client';
import WithdrawPin, { pinMessage } from '../../../components/WithdrawPin';

type Sec = { hasPin: boolean; lockedUntil: string | null; cooldownUntil: string | null; frozen: boolean; fee: number };
const box = 'w-full rounded-xl border border-gray-200 px-3 py-2.5 text-base tracking-widest focus:outline-none focus:ring-2 focus:ring-zana-primary/30';
const d6 = (v: string) => v.replace(/\D/g, '').slice(0, 6);
const until = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function PinSecurityPage() {
  const router = useRouter();
  const [sec, setSec] = useState<Sec | null>(null);
  const [cur, setCur] = useState(''); const [a, setA] = useState(''); const [b, setB] = useState('');
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(''); const [ok, setOk] = useState(false);
  const [dummy, setDummy] = useState('');
  const load = () => api.get<Sec>('/wallet/withdrawal-security').then(setSec).catch(() => {});
  useEffect(() => { load(); }, []);

  const change = async () => {
    setBusy(true); setMsg(''); setOk(false);
    try { await api.post('/wallet/withdrawal-pin', { pin: a, currentPin: cur }); setOk(true); setCur(''); setA(''); setB(''); load(); }
    catch (e: any) { setMsg(pinMessage(e) ?? 'Could not change the PIN. Try again.'); }
    finally { setBusy(false); }
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-10">
      <div className="bg-zana-primary-dark px-4 pt-12 pb-6">
        <button onClick={() => router.back()} className="mb-3 text-sm text-white/70">← Back</button>
        <h1 className="text-xl font-bold text-white">PIN & safety</h1>
        <p className="mt-1 text-xs text-white/60">Protect your money with your own 6-digit PIN</p>
      </div>
      <div className="space-y-4 p-4">
        {!sec ? <div className="flex justify-center py-16"><Loader2 className="animate-spin text-gray-400" /></div> : (<>
          <div className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
            <div className="flex items-center gap-3">
              <span className={`flex h-10 w-10 items-center justify-center rounded-full ${sec.frozen || sec.lockedUntil ? 'bg-red-50 text-red-600' : sec.hasPin ? 'bg-green-50 text-green-600' : 'bg-amber-50 text-amber-600'}`}>
                {sec.frozen || sec.lockedUntil ? <ShieldAlert size={20} /> : <ShieldCheck size={20} />}
              </span>
              <div>
                <p className="font-semibold text-gray-900">{sec.frozen ? 'Withdrawals paused' : sec.lockedUntil ? 'PIN locked' : sec.hasPin ? 'Withdrawals protected' : 'No PIN yet'}</p>
                <p className="text-xs text-gray-500">{sec.frozen ? 'Contact Zana support to reopen them.' : sec.lockedUntil ? `Too many wrong tries. Try again after ${until(sec.lockedUntil)}.` : sec.hasPin ? 'Your PIN is needed for every withdrawal.' : 'Create a PIN to withdraw.'}</p>
              </div>
            </div>
            {sec.cooldownUntil && <div className="flex items-center gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-800"><Clock size={14} />Your PIN was just reset. Withdrawals open again {until(sec.cooldownUntil)}.</div>}
          </div>

          {!sec.hasPin ? (
            <div className="rounded-2xl bg-white p-4 shadow-sm"><WithdrawPin pin={dummy} setPin={setDummy} onStatus={() => load()} /></div>
          ) : (<>
            <div className="space-y-2 rounded-2xl bg-white p-4 shadow-sm">
              <p className="flex items-center gap-2 font-semibold text-gray-900"><Lock size={16} /> Change PIN</p>
              <input type="password" inputMode="numeric" value={cur} onChange={e => setCur(d6(e.target.value))} placeholder="Current PIN" className={box} />
              <input type="password" inputMode="numeric" value={a} onChange={e => setA(d6(e.target.value))} placeholder="New PIN" className={box} />
              <input type="password" inputMode="numeric" value={b} onChange={e => setB(d6(e.target.value))} placeholder="Repeat new PIN" className={box} />
              {b.length === 6 && a !== b && <p className="text-xs text-red-600">The two PINs do not match.</p>}
              {msg && <p className="text-xs text-red-600">{msg}</p>}
              {ok && <p className="text-xs font-semibold text-green-600">PIN changed.</p>}
              <button onClick={change} disabled={busy || cur.length !== 6 || a.length !== 6 || a !== b} className="w-full rounded-xl bg-zana-primary py-2.5 font-semibold text-white disabled:opacity-40">Change PIN</button>
            </div>
            <div className="rounded-2xl bg-white p-4 shadow-sm">
              <p className="mb-1 font-semibold text-gray-900">Forgot your PIN?</p>
              <WithdrawPin pin={dummy} setPin={setDummy} />
            </div>
          </>)}

          <div className="rounded-2xl bg-white p-4 text-sm shadow-sm">
            <p className="mb-2 font-semibold text-gray-900">How fees work</p>
            <ul className="space-y-1.5 text-xs text-gray-600">
              <li>• Withdrawing from your wallet costs <b>{sec.fee.toLocaleString()} RWF</b> per withdrawal.</li>
              <li>• Pay from <b>market runs</b> goes straight to your MoMo with <b>no withdrawal fee</b>.</li>
              <li>• After a PIN reset, withdrawals wait 24 hours for your safety.</li>
              <li>• Never share your PIN. Zana staff will never ask for it.</li>
            </ul>
          </div>
        </>)}
      </div>
    </div>
  );
}
