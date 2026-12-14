'use client';
import { useEffect, useState } from 'react';
import { api } from '../lib/api/client';
import { AlertTriangle, CheckCircle2, Clock3, KeyRound, ShieldCheck } from 'lucide-react';

export type EversendKeyStatus = {
  configured: boolean; environment: string; clientIdHint: string | null;
  credentialsRotatedAt: string | null; daysSinceRotation: number | null; rotationIntervalDays: number;
  rotationStatus: 'OK' | 'DUE_SOON' | 'OVERDUE' | 'NOT_CONFIGURED'; pendingPayments: number;
};

export default function EversendKeyRotation() {
  const [s, setS] = useState<EversendKeyStatus | null>(null);
  const [id, setId] = useState('');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const load = () => api.get<EversendKeyStatus>('/admin/settings/payments/eversend').then(setS).catch(() => {});
  useEffect(() => { void load(); }, []);
  if (!s || !s.configured) return null;

  const left = s.rotationIntervalDays - (s.daysSinceRotation ?? 0);
  const tone = s.rotationStatus === 'OVERDUE' ? 'border-red-200 bg-red-50 text-red-800'
    : s.rotationStatus === 'DUE_SOON' ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-emerald-100 bg-emerald-50 text-emerald-900';

  const rotate = async () => {
    setBusy(true); setErr(''); setMsg('');
    try {
      const v = await api.post<EversendKeyStatus>('/admin/settings/payments/eversend/rotate', { clientId: id.trim(), clientSecret: secret.trim() });
      setS(v); setId(''); setSecret('');
      setMsg('New keys verified and activated. Your old keys were not touched by this step: revoke them at Eversend once no payments are pending.');
    } catch (e: any) {
      setErr(/REJECTED/.test(String(e?.message)) ? 'Eversend did not accept the new keys, so your current keys are still in use and nothing changed. Check them and try again.' : (e?.message || 'Could not rotate the keys.'));
    } finally { setBusy(false); }
  };

  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#E3F5F1] text-[#00806A]"><KeyRound size={20} /></div>
        <div>
          <h2 className="text-lg font-black text-slate-900">API key rotation</h2>
          <p className="mt-1 text-sm text-slate-500">Replace your Eversend keys every {s.rotationIntervalDays} days. Rotating is safe: the new keys are checked with Eversend first, and payments that are still pending are not affected.</p>
        </div>
      </div>

      <div className={'mt-4 flex items-center gap-2 rounded-2xl border px-4 py-3 text-sm font-semibold ' + tone}>
        {s.rotationStatus === 'OK' ? <CheckCircle2 size={17} /> : s.rotationStatus === 'OVERDUE' ? <AlertTriangle size={17} /> : <Clock3 size={17} />}
        {s.rotationStatus === 'OVERDUE' ? `Rotation overdue by ${Math.abs(left)} day${Math.abs(left) === 1 ? '' : 's'}. Please rotate now.`
          : s.rotationStatus === 'DUE_SOON' ? `Rotate within ${left} day${left === 1 ? '' : 's'}.`
          : `Keys are ${s.daysSinceRotation} day${s.daysSinceRotation === 1 ? '' : 's'} old. Next rotation in ${left} days.`}
        {s.clientIdHint && <span className="ml-auto font-mono text-xs font-normal opacity-70">{s.clientIdHint}</span>}
      </div>

      <div className="mt-3 rounded-2xl bg-slate-50 p-3 text-xs leading-5 text-slate-600">
        <b className="text-slate-800">{s.pendingPayments} payment{s.pendingPayments === 1 ? '' : 's'} waiting for Eversend.</b>{' '}
        They keep working through a rotation. {s.pendingPayments > 0 ? 'Wait until this reaches 0 before revoking your old key at Eversend.' : 'It is a good moment to revoke the old key at Eversend after rotating.'}
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <input value={id} onChange={e => setId(e.target.value)} type="password" autoComplete="new-password" placeholder={`New Client ID (${s.environment})`} className="rounded-xl border border-slate-200 px-4 py-3 font-mono text-sm" />
        <input value={secret} onChange={e => setSecret(e.target.value)} type="password" autoComplete="new-password" placeholder="New Client Secret" className="rounded-xl border border-slate-200 px-4 py-3 font-mono text-sm" />
      </div>
      <button type="button" onClick={rotate} disabled={busy || !id.trim() || !secret.trim()} className="mt-3 inline-flex items-center gap-2 rounded-xl bg-[#00A082] px-5 py-3 text-sm font-bold text-white disabled:opacity-50">
        <ShieldCheck size={16} /> {busy ? 'Checking with Eversend…' : 'Verify and rotate keys'}
      </button>
      {(msg || err) && <p role="status" className={'mt-3 rounded-xl border p-3 text-sm ' + (err ? 'border-red-100 bg-red-50 text-red-700' : 'border-emerald-100 bg-emerald-50 text-emerald-800')}>{err || msg}</p>}
    </section>
  );
}
