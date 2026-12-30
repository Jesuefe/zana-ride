'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../lib/api/client';
import { HoldForm } from '../../../components/DriverHold';

// Operations lift a rider's lock (3 late cancellations in 24 h) so they can book now. Frees one ride only.
function LiftLock({ id, until, onDone, onError }: { id: string; until: string; onDone: () => void; onError: (m: string) => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className="mt-1 space-y-1.5">
      <div className="flex items-center gap-2"><span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-800">Locked until {new Date(until).toLocaleTimeString('en-GB', { timeZone: 'Africa/Kigali', hour: '2-digit', minute: '2-digit' })}</span>
        {!open && <button onClick={() => setOpen(true)} className="text-xs font-bold text-slate-700 underline">Lift lock</button>}</div>
      {open && (
        <div className="flex flex-wrap gap-2">
          <input value={reason} onChange={e => setReason(e.target.value)} placeholder="Why? (e.g. support chat, ride was cancelled by driver)" className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs" />
          <button disabled={busy || reason.trim().length < 5} onClick={async () => { setBusy(true); try { await api.post(`/admin/cancellations/customers/${id}/lift-lock`, { reason: reason.trim() }); onDone(); } catch (e) { onError(String((e as any)?.message ?? 'That did not work')); } finally { setBusy(false); } }} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40">Let them book one ride</button>
          <button onClick={() => setOpen(false)} className="text-xs font-bold text-slate-500">Cancel</button>
        </div>
      )}
    </div>
  );
}

type Row = { id: string; tripId: string; cancelledBy: 'CUSTOMER' | 'DRIVER'; stage: string; reason?: string | null; createdAt: string; customerName?: string | null; driverName?: string | null; driverPlate?: string | null };
type Top = { id: string; name?: string | null; phone?: string | null; plate?: string | null; total: number; counted: number; beforePickup: number; afterArrived: number; inProgress: number; rides?: number; lockedUntil?: string | null; accepted?: number; cancelRate: number | null; holdUntil?: string | null; approvalStatus?: string | null };
type Summary = { days: number; totals: Record<string, number>; customers: Top[]; drivers: Top[] };

const STAGE: Record<string, string> = { BEFORE_ASSIGN: 'Before a driver', BEFORE_PICKUP: 'Driver on the way', AFTER_ARRIVED: 'Driver had arrived', IN_PROGRESS: 'During the ride' };
const when = (d?: string | null) => (d ? new Date(d).toLocaleString('en-GB', { timeZone: 'Africa/Kigali', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const say = (e: any) => String(e?.message ?? 'That did not work');
const field = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';

function Stat({ label, value }: { label: string; value: number | string }) {
  return <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200"><p className="text-xs font-semibold text-slate-500">{label}</p><p className="mt-1 text-2xl font-black text-slate-900">{value}</p></div>;
}

export default function CancellationsPage() {
  const [days, setDays] = useState('30');
  const [by, setBy] = useState('');
  const [stage, setStage] = useState('');
  const [sum, setSum] = useState<Summary | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [err, setErr] = useState('');
  const load = useCallback(async () => {
    setErr('');
    try {
      const qs = new URLSearchParams({ days, ...(by ? { by } : {}), ...(stage ? { stage } : {}) });
      const [s, r] = await Promise.all([api.get<Summary>(`/admin/cancellations/summary?days=${days}`), api.get<Row[]>(`/admin/cancellations?${qs}`)]);
      setSum(s); setRows(r);
    } catch (e) { setErr(say(e)); }
  }, [days, by, stage]);
  useEffect(() => { void load(); }, [load]);

  const t = sum?.totals;
  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-xl font-black text-slate-900">Ride cancellations</h1><p className="text-sm text-slate-500">Who cancelled, when in the ride, and why. Repeat cancellers at the top.</p></div>
        <select className={field} value={days} onChange={e => setDays(e.target.value)} aria-label="Period"><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option></select>
      </div>
      {err && <p className="rounded-lg bg-red-50 p-3 text-sm font-semibold text-red-700">{err}</p>}

      {t && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
          <Stat label="All cancellations" value={t.total} /><Stat label="By riders" value={t.byCustomer} /><Stat label="By drivers" value={t.byDriver} />
          <Stat label="Before a driver" value={t.beforeAssign} /><Stat label="Driver on the way" value={t.beforePickup} /><Stat label="Driver had arrived" value={t.afterArrived} /><Stat label="During the ride" value={t.inProgress} />
        </div>
      )}
      <p className="text-xs text-slate-500">Cancelling before a driver is found is free and is not counted against a rider. A rider with 3 late cancellations in 24 hours cannot request a new ride until the oldest one is a day old. A driver with 4 in 24 hours is taken offline for 2 hours.</p>

      <div className="grid gap-6 xl:grid-cols-2">
        <section className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
          <h2 className="mb-3 text-sm font-black text-slate-900">Riders who cancel most</h2>
          {sum?.customers.length === 0 && <p className="text-sm text-slate-500">No rider cancellations in this period.</p>}
          <ul className="divide-y divide-slate-100">
            {sum?.customers.map(c => (
              <li key={c.id} className="py-2.5 text-sm">
                <div className="flex items-center justify-between gap-3"><b className="text-slate-900">{c.name ?? 'Unknown'}</b><span className="font-bold text-slate-900">{c.counted} late <span className="font-normal text-slate-500">of {c.total}</span></span></div>
                <p className="text-xs text-slate-500">{c.phone} · {c.rides ?? 0} rides requested{c.cancelRate != null ? ` · ${c.cancelRate}% cancelled` : ''} · driver on the way {c.beforePickup}, driver arrived {c.afterArrived}, mid-ride {c.inProgress}</p>
                {c.lockedUntil && new Date(c.lockedUntil) > new Date() && <LiftLock id={c.id} until={c.lockedUntil} onDone={load} onError={setErr} />}
              </li>
            ))}
          </ul>
        </section>
        <section className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
          <h2 className="mb-3 text-sm font-black text-slate-900">Drivers who cancel most</h2>
          {sum?.drivers.length === 0 && <p className="text-sm text-slate-500">No driver cancellations in this period.</p>}
          <ul className="divide-y divide-slate-100">
            {sum?.drivers.map(d => (
              <li key={d.id} className="py-2.5 text-sm">
                <div className="flex items-center justify-between gap-3"><b className="text-slate-900">{d.name ?? 'Unknown'} <span className="font-normal text-slate-500">{d.plate}</span></b><span className="font-bold text-slate-900">{d.counted} after accepting</span></div>
                <p className="text-xs text-slate-500">{d.accepted ?? 0} rides accepted{d.cancelRate != null ? ` · ${d.cancelRate}% cancelled` : ''} · on the way {d.beforePickup}, at pickup {d.afterArrived}, mid-ride {d.inProgress}</p>
                {d.holdUntil && new Date(d.holdUntil) > new Date() ? (
                  <div className="mt-1 flex items-center gap-2"><span className="rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-800">On hold until {when(d.holdUntil)}</span>
                    <button onClick={async () => { try { await api.delete(`/admin/cancellations/drivers/${d.id}/hold`); void load(); } catch (e) { setErr(say(e)); } }} className="text-xs font-bold text-slate-700 underline">Lift hold</button></div>
                ) : <div className="mt-1"><HoldForm driverId={d.id} onDone={load} /></div>}
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="mr-auto text-sm font-black text-slate-900">Every cancellation</h2>
          <select className={field} value={by} onChange={e => setBy(e.target.value)} aria-label="Cancelled by"><option value="">Riders and drivers</option><option value="CUSTOMER">Riders</option><option value="DRIVER">Drivers</option></select>
          <select className={field} value={stage} onChange={e => setStage(e.target.value)} aria-label="Stage"><option value="">Any stage</option>{Object.entries(STAGE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-slate-500"><tr><th className="py-2 pr-3">When</th><th className="pr-3">Cancelled by</th><th className="pr-3">Rider</th><th className="pr-3">Driver</th><th className="pr-3">Stage</th><th>Reason</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(r => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap py-2 pr-3 text-slate-600">{when(r.createdAt)}</td>
                  <td className="pr-3 font-semibold">{r.cancelledBy === 'DRIVER' ? 'Driver' : 'Rider'}</td>
                  <td className="pr-3">{r.customerName ?? '—'}</td>
                  <td className="pr-3">{r.driverName ?? '—'}{r.driverPlate ? ` · ${r.driverPlate}` : ''}</td>
                  <td className="pr-3">{STAGE[r.stage] ?? r.stage}</td>
                  <td className="text-slate-700">{r.reason || <span className="text-slate-400">No reason given</span>}</td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-slate-500">No cancellations match.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
