'use client';

import { useEffect, useState } from 'react';
import { api } from '../lib/api/client';

type Sec = { hasPin: boolean; lockedUntil: string | null; cooldownUntil: string | null; frozen: boolean; fee: number };

const MESSAGES: [string, string][] = [
  ['WITHDRAWAL_PIN_NOT_SET', 'Create your withdrawal PIN first.'],
  ['WITHDRAWAL_PIN_LOCKED', 'Too many wrong PINs. Try again later.'],
  ['WITHDRAWAL_PIN_COOLDOWN', 'PIN was just reset. Withdrawals open again after the 24-hour safety wait.'],
  ['WITHDRAWAL_PIN_INVALID', 'Wrong PIN.'],
  ['WITHDRAWALS_FROZEN', 'Withdrawals are paused on your account. Contact Zana support.'],
  ['PIN_TOO_SIMPLE', 'Choose a PIN that is not all the same or in a row (like 123456).'],
  ['PIN_MUST_BE_6_DIGITS', 'The PIN must be exactly 6 digits.'],
  ['RESET_CODE_EXPIRED', 'That code has expired. Ask for a new one.'],
  ['RESET_CODE_INVALID', 'That code is not right.'],
  ['EMAIL_REQUIRED_FOR_PIN_RESET', 'Add an email to your profile to reset your PIN.'],
];
export const pinMessage = (e: any) => {
  const m = String(e?.message ?? '');
  const hit = MESSAGES.find(([k]) => m.includes(k));
  if (!hit) return null;
  const extra = m.match(/WITHDRAWAL_PIN_INVALID:(\d+)/);
  return hit[1] + (extra ? ` ${extra[1]} tries left.` : '');
};

const box = 'w-full border border-gray-200 rounded-xl px-3 py-2.5 text-base tracking-widest focus:outline-none focus:ring-2 focus:ring-zana-primary/30';
const digits = (v: string) => v.replace(/\D/g, '').slice(0, 6);

/** Withdrawal PIN: create it once, enter it for each withdrawal, reset it by emailed code. */
export default function WithdrawPin({ pin, setPin, onStatus }: { pin: string; setPin: (v: string) => void; onStatus?: (s: Sec) => void }) {
  const [sec, setSec] = useState<Sec | null>(null);
  const [mode, setMode] = useState<'enter' | 'create' | 'reset'>('enter');
  const [a, setA] = useState(''); const [b, setB] = useState(''); const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(''); const [sent, setSent] = useState(false);

  const load = () => api.get<Sec>('/wallet/withdrawal-security').then(s => { setSec(s); onStatus?.(s); if (!s.hasPin) setMode('create'); }).catch(() => {});
  useEffect(() => { load(); }, []);

  const run = async (fn: () => Promise<any>, ok?: () => void) => {
    setBusy(true); setMsg('');
    try { await fn(); ok?.(); } catch (e: any) { setMsg(pinMessage(e) ?? 'Something went wrong. Try again.'); } finally { setBusy(false); }
  };

  if (!sec) return null;
  const btn = 'w-full bg-zana-primary text-white font-semibold py-2.5 rounded-xl disabled:opacity-40';

  if (mode === 'create') return (
    <div className="space-y-2 bg-gray-50 rounded-xl p-3">
      <p className="text-sm font-semibold text-gray-900">Create your withdrawal PIN</p>
      <p className="text-xs text-gray-500">6 digits. You will enter it every time you withdraw. Zana staff can never see it.</p>
      <input type="password" inputMode="numeric" value={a} onChange={e => setA(digits(e.target.value))} placeholder="New PIN" className={box} />
      <input type="password" inputMode="numeric" value={b} onChange={e => setB(digits(e.target.value))} placeholder="Repeat PIN" className={box} />
      {msg && <p className="text-xs text-red-600">{msg}</p>}
      <button className={btn} disabled={busy || a.length !== 6 || a !== b}
        onClick={() => run(() => api.post('/wallet/withdrawal-pin', { pin: a }), () => { setA(''); setB(''); setMode('enter'); load(); })}>Save PIN</button>
      {a.length === 6 && b.length === 6 && a !== b && <p className="text-xs text-red-600">The two PINs do not match.</p>}
    </div>
  );

  if (mode === 'reset') return (
    <div className="space-y-2 bg-gray-50 rounded-xl p-3">
      <p className="text-sm font-semibold text-gray-900">Reset withdrawal PIN</p>
      {!sent ? (
        <>
          <p className="text-xs text-gray-500">We will email you a code. After a reset, withdrawals wait 24 hours for your safety.</p>
          <button className={btn} disabled={busy} onClick={() => run(() => api.post('/wallet/withdrawal-pin/reset-request'), () => setSent(true))}>Email me a code</button>
        </>
      ) : (
        <>
          <input inputMode="numeric" value={code} onChange={e => setCode(digits(e.target.value))} placeholder="Code from email" className={box} />
          <input type="password" inputMode="numeric" value={a} onChange={e => setA(digits(e.target.value))} placeholder="New PIN" className={box} />
          <button className={btn} disabled={busy || code.length !== 6 || a.length !== 6}
            onClick={() => run(() => api.post('/wallet/withdrawal-pin/reset-confirm', { code, pin: a }), () => { setA(''); setCode(''); setSent(false); setMode('enter'); load(); })}>Set new PIN</button>
        </>
      )}
      {msg && <p className="text-xs text-red-600">{msg}</p>}
      <button className="text-xs text-gray-500 underline" onClick={() => { setMode('enter'); setSent(false); setMsg(''); }}>Back</button>
    </div>
  );

  return (
    <div className="space-y-1.5">
      <label className="text-xs font-medium text-gray-500 block">Withdrawal PIN</label>
      <input type="password" inputMode="numeric" value={pin} onChange={e => setPin(digits(e.target.value))} placeholder="••••••" className={box} />
      {sec.frozen && <p className="text-xs text-red-600">{MESSAGES.find(m => m[0] === 'WITHDRAWALS_FROZEN')![1]}</p>}
      {sec.lockedUntil && <p className="text-xs text-red-600">{MESSAGES.find(m => m[0] === 'WITHDRAWAL_PIN_LOCKED')![1]}</p>}
      {sec.cooldownUntil && <p className="text-xs text-amber-600">{MESSAGES.find(m => m[0] === 'WITHDRAWAL_PIN_COOLDOWN')![1]}</p>}
      <button type="button" className="text-xs text-zana-primary underline" onClick={() => setMode('reset')}>Forgot PIN?</button>
    </div>
  );
}
