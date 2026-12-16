'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../lib/api/client';

type Req = {
  id: string; userId: string; status: string; requestedVia: string; reason?: string | null; walletBalanceAtRequest: number;
  payoutAmount?: number | null; payoutMethod?: string | null; payoutReference?: string | null; payoutAt?: string | null;
  handledByName?: string | null; note?: string | null; createdAt: string; completedAt?: string | null;
  user?: { firstName?: string; lastName?: string; phone?: string; email?: string } | null;
  balance?: number; activeTrips?: number; activeOrders?: number; canWork?: boolean;
};

const when = (d?: string | null) => (d ? new Date(d).toLocaleString('en-GB', { timeZone: 'Africa/Kigali', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const nameOf = (u?: Req['user']) => [u?.firstName, u?.lastName].filter(Boolean).join(' ') || u?.phone || 'Unknown';
const field = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
const CHIP: Record<string, string> = {
  REQUESTED: 'bg-amber-100 text-amber-800', PAYOUT_DONE: 'bg-sky-100 text-sky-800', COMPLETED: 'bg-emerald-100 text-emerald-800',
  REJECTED: 'bg-slate-200 text-slate-700', CANCELLED: 'bg-slate-200 text-slate-700',
};
const LABEL: Record<string, string> = { REQUESTED: 'Waiting', PAYOUT_DONE: 'Paid out, ready to delete', COMPLETED: 'Account deleted', REJECTED: 'Turned down', CANCELLED: 'Cancelled by customer' };
const say = (e: any) => { const m = String(e?.message ?? 'That did not work'); return m.replace(/^PAYOUT_REQUIRED:\s*/, ''); };

function Detail({ id, onChanged }: { id: string; onChanged: () => void }) {
  const [d, setD] = useState<Req | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [method, setMethod] = useState('Eversend');
  const [reference, setReference] = useState('');
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const load = useCallback(() => api.get<Req>(`/admin/deletion-requests/${id}`).then(setD).catch(() => setErr('Could not open this request.')), [id]);
  useEffect(() => { setD(null); setErr(''); void load(); }, [load]);
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); setErr(''); try { await fn(); await load(); onChanged(); } catch (e) { setErr(say(e)); } setBusy(false); };
  if (!d) return <p className="p-6 text-sm text-slate-500">{err || 'Loading…'}</p>;
  const open = d.status === 'REQUESTED' || d.status === 'PAYOUT_DONE';
  const balance = d.balance ?? 0;
  const blocked = (d.activeTrips ?? 0) + (d.activeOrders ?? 0) > 0;
  return (
    <div className="space-y-4 p-4">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-black text-slate-900">{nameOf(d.user)}</h2>
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${CHIP[d.status] ?? 'bg-slate-100'}`}>{LABEL[d.status] ?? d.status}</span>
        </div>
        <p className="text-xs text-slate-500">{d.user?.phone}{d.user?.email ? ` · ${d.user.email}` : ''} · asked {when(d.createdAt)} · {d.requestedVia === 'SUPPORT' ? 'filed by support' : 'asked in the app'}</p>
        {d.reason && <p className="mt-1 text-xs text-slate-600">Reason: {d.reason}</p>}
      </div>

      <div className="rounded-lg bg-slate-50 p-3 text-sm">
        <p className="flex justify-between"><span className="text-slate-500">Wallet balance now</span><b>{balance.toLocaleString()} RWF</b></p>
        <p className="flex justify-between"><span className="text-slate-500">When they asked</span><span>{d.walletBalanceAtRequest.toLocaleString()} RWF</span></p>
        <p className="flex justify-between"><span className="text-slate-500">Rides or orders in progress</span><span>{(d.activeTrips ?? 0) + (d.activeOrders ?? 0)}</span></p>
        {d.payoutAmount != null && <p className="mt-2 border-t border-slate-200 pt-2 text-xs text-slate-700">Paid out {d.payoutAmount.toLocaleString()} RWF by {d.payoutMethod} · ref {d.payoutReference} · {when(d.payoutAt)}{d.handledByName ? ` · ${d.handledByName}` : ''}</p>}
        {d.note && <p className="mt-2 text-xs text-slate-600">Note: {d.note}</p>}
      </div>

      {err && <p className="rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{err}</p>}

      {open && d.canWork && (
        <>
          {balance > 0 && d.status === 'REQUESTED' && (
            <div className="space-y-2 rounded-lg border border-sky-200 p-3">
              <p className="text-sm font-bold text-slate-900">Step 1: pay the customer their money</p>
              <p className="text-xs text-slate-600">Send {balance.toLocaleString()} RWF to the customer yourself (Eversend or mobile money), then record it here. Recording it sets their wallet to zero, so do it only after the money has gone.</p>
              <input value={method} onChange={e => setMethod(e.target.value)} placeholder="How it was sent (Eversend, MTN MoMo…)" className={field} />
              <input value={reference} onChange={e => setReference(e.target.value)} placeholder="Transfer reference" className={field} />
              <input value={phone} onChange={e => setPhone(e.target.value)} placeholder="Number it was sent to (optional)" className={field} />
              <button disabled={busy} onClick={() => { if (window.confirm(`Confirm you have already sent ${balance.toLocaleString()} RWF to the customer?`)) run(() => api.patch(`/admin/deletion-requests/${d.id}/payout`, { method, reference, phone })); }} className="w-full rounded-lg bg-sky-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-40">Record payout and clear wallet</button>
            </div>
          )}
          <div className="space-y-2 rounded-lg border border-red-200 p-3">
            <p className="text-sm font-bold text-slate-900">{balance > 0 ? 'Step 2: delete the account' : 'Delete the account'}</p>
            <p className="text-xs text-slate-600">Removes the customer&rsquo;s personal details and blocks sign-in. Ride, order and payment records are kept. This cannot be undone.</p>
            <button disabled={busy || balance > 0 || blocked} onClick={() => { if (window.confirm(`Delete ${nameOf(d.user)}'s account? This cannot be undone.`)) run(() => api.patch(`/admin/deletion-requests/${d.id}/complete`)); }} className="w-full rounded-lg bg-red-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-40">Delete account</button>
            {balance > 0 && <p className="text-xs text-amber-700">Locked until the wallet balance is paid out.</p>}
            {blocked && <p className="text-xs text-amber-700">Locked while a ride or order is in progress.</p>}
          </div>
          {d.status === 'REQUESTED' && (
            <div className="space-y-2">
              <input value={note} onChange={e => setNote(e.target.value)} placeholder="Why turn it down (shown only to staff)" className={field} />
              <button disabled={busy || note.trim().length < 5} onClick={() => run(() => api.patch(`/admin/deletion-requests/${d.id}/reject`, { note }))} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-bold text-slate-700 disabled:opacity-40">Turn down request</button>
            </div>
          )}
        </>
      )}
      {open && !d.canWork && <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">Only Operations can pay out and delete accounts. This request is waiting for them.</p>}
    </div>
  );
}

export default function AccountDeletionsPage() {
  const [tab, setTab] = useState<'open' | 'ALL'>('open');
  const [rows, setRows] = useState<Req[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setRows(await api.get<Req[]>(`/admin/deletion-requests${tab === 'ALL' ? '?status=ALL' : ''}`)); setError(''); }
    catch { setError('Could not load deletion requests.'); }
    setLoaded(true);
  }, [tab]);
  useEffect(() => { void load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);

  return (
    <div className="p-4 lg:p-6">
      <div className="mb-4">
        <h1 className="text-xl font-black text-slate-900">Account deletions</h1>
        <p className="text-sm text-slate-500">Customers ask in the app, or support files a request from live chat. An account can only be deleted from a request, and only after any wallet balance has been paid out.</p>
      </div>
      <div className="mb-3 flex gap-2">
        {([['open', 'Open'], ['ALL', 'All']] as const).map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={`rounded-lg px-3 py-1.5 text-xs font-bold ${tab === k ? 'bg-[#00A082] text-white' : 'bg-slate-100 text-slate-700'}`}>{l}</button>)}
      </div>
      {error && <p className="mb-3 rounded-lg bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
      <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
        <div className="space-y-2">
          {loaded && rows.length === 0 && <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500">No deletion requests.</p>}
          {rows.map(r => (
            <button key={r.id} onClick={() => setSelected(r.id)} className={`w-full rounded-xl border p-3 text-left ${selected === r.id ? 'border-[#00A082] bg-emerald-50' : 'border-slate-200 bg-white'}`}>
              <div className="flex items-center justify-between gap-2"><span className="truncate text-sm font-bold text-slate-900">{nameOf(r.user)}</span><span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${CHIP[r.status] ?? 'bg-slate-100'}`}>{LABEL[r.status] ?? r.status}</span></div>
              <p className="mt-0.5 text-xs text-slate-500">{r.user?.phone} · {when(r.createdAt)}{r.walletBalanceAtRequest > 0 ? ` · ${r.walletBalanceAtRequest.toLocaleString()} RWF in wallet` : ''}</p>
            </button>
          ))}
        </div>
        <div className="rounded-xl border border-slate-200 bg-white">
          {selected ? <Detail id={selected} onChanged={load} /> : <p className="p-6 text-sm text-slate-400">Choose a request.</p>}
        </div>
      </div>
    </div>
  );
}
