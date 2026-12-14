'use client';
import { useEffect, useState } from 'react';
import { api } from '../lib/api/client';
import { AlertTriangle, CheckCircle2, Clock3, KeyRound, ShieldCheck } from 'lucide-react';

export type EversendKeyStatus = {
  configured: boolean; environment: string; clientIdHint: string | null;
  credentialsRotatedAt: string | null; daysSinceRotation: number | null; rotationIntervalDays: number;
  rotationStatus: 'OK' | 'DUE_SOON' | 'OVERDUE' | 'NOT_CONFIGURED' | 'REVOKED'; pendingPayments: number;
};

export default function EversendKeyRotation() {
  const [s, setS] = useState<EversendKeyStatus | null>(null);
  const [id, setId] = useState('');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [confirming, setConfirming] = useState(false);

  const load = () => api.get<EversendKeyStatus>('/admin/settings/payments/eversend').then(setS).catch(() => {});
  useEffect(() => { void load(); }, []);
  if (!s || (!s.configured && s.rotationStatus !== 'REVOKED')) return null;

  const revoke = async () => {
    setBusy(true); setErr(''); setMsg('');
    try {
      const v = await api.post<EversendKeyStatus>('/admin/settings/payments/eversend/revoke');
      setS(v); setConfirming(false);
    } catch (e: any) { setErr(e?.message || 'Could not revoke the keys.'); } finally { setBusy(false); }
  };

  // After a revoke: Zana holds no keys, so ask for new ones, check them, and switch payments back on.
  const enterNew = async () => {
    setBusy(true); setErr(''); setMsg('');
    try {
      await api.patch('/admin/settings/payments/eversend', { environment: s.environment, clientId: id.trim(), clientSecret: secret.trim() });
      try { await api.post('/admin/settings/payments/eversend/test'); }
      catch {
        await api.post('/admin/settings/payments/eversend/revoke').catch(() => {});
        setErr('Eversend did not accept these keys, so nothing was activated. Check them and try again.');
        await load(); return;
      }
      setId(''); setSecret(''); await load();
      setMsg('New keys verified. Payments are back on, and waiting payments will be confirmed again.');
    } catch (e: any) { setErr(e?.message || 'Could not save the keys.'); } finally { setBusy(false); }
  };

  if (!s.configured) {
    return (
      <section className="rounded-3xl border border-red-200 bg-red-50 p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-red-100 text-red-700"><AlertTriangle size={20} /></div>
          <div>
            <h2 className="text-lg font-black text-red-900">API keys revoked: payments are paused</h2>
            <p className="mt-1 text-sm text-red-800">Zana no longer holds any Eversend key. Wallet top-ups and mobile money checkouts will fail until you enter new keys. Payments already waiting stay as they are and are confirmed again once new keys are in.</p>
          </div>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <input value={id} onChange={e => setId(e.target.value)} type="password" autoComplete="new-password" placeholder={`New Client ID (${s.environment})`} className="rounded-xl border border-red-200 bg-white px-4 py-3 font-mono text-sm" />
          <input value={secret} onChange={e => setSecret(e.target.value)} type="password" autoComplete="new-password" placeholder="New Client Secret" className="rounded-xl border border-red-200 bg-white px-4 py-3 font-mono text-sm" />
        </div>
        <button type="button" onClick={enterNew} disabled={busy || !id.trim() || !secret.trim()} className="mt-3 inline-flex items-center gap-2 rounded-xl bg-[#00A082] px-5 py-3 text-sm font-bold text-white disabled:opacity-50">
          <ShieldCheck size={16} /> {busy ? 'Checking with Eversend…' : 'Save new keys and resume payments'}
        </button>
        {(msg || err) && <p role="status" className={'mt-3 rounded-xl border p-3 text-sm ' + (err ? 'border-red-200 bg-white text-red-700' : 'border-emerald-100 bg-emerald-50 text-emerald-800')}>{err || msg}</p>}
      </section>
    );
  }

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

      <div className="mt-5 border-t border-slate-100 pt-4">
        {!confirming ? (
          <button type="button" onClick={() => setConfirming(true)} className="inline-flex items-center gap-2 rounded-xl border border-red-200 bg-white px-4 py-2.5 text-sm font-bold text-red-700">
            <AlertTriangle size={15} /> Revoke keys now (emergency)
          </button>
        ) : (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-4">
            <b className="text-sm text-red-900">Remove the Eversend keys from Zana right now?</b>
            <p className="mt-1 text-xs leading-5 text-red-800">Payments stop immediately: top-ups and mobile money checkouts will fail until you enter new keys. {s.pendingPayments} waiting payment{s.pendingPayments === 1 ? '' : 's'} stay untouched and resume with the new keys. This does not revoke the key inside Eversend. Do that in your Eversend dashboard too.</p>
            <div className="mt-3 flex gap-2">
              <button type="button" onClick={revoke} disabled={busy} className="rounded-xl bg-red-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{busy ? 'Revoking…' : 'Yes, revoke now'}</button>
              <button type="button" onClick={() => setConfirming(false)} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-600">Cancel</button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
